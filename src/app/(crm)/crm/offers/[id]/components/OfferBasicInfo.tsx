'use client';
import OfferAudienceFields from '@/components/crm/offers/OfferAudienceFields';
import { OFFER_AUDIENCE_SAVED } from '@/components/crm/offers/useOfferAudience';
import { offerNeedsTables } from '@/lib/CRM/Offers/audiencePricing';

import { useState, useEffect, useCallback, forwardRef, useImperativeHandle, useRef } from 'react';
import { Building2, Calculator, Calendar, DollarSign, FileText, Image as ImageIcon, MapPin, Phone, TextQuote, Upload, User } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import OfferAssumptionsSection from './OfferAssumptionsSection';
import {
  normalizeEventAssumptionItems,
} from '@/lib/CRM/Offers/eventAssumptions';
import ClientSelectorTabs from '@/components/crm/ClientSelectorTabs';
import LocationSelector from '@/components/crm/LocationSelector';
import SearchCombobox from '@/components/crm/SearchCombobox';
import { resolveOfferSchedule } from '@/lib/CRM/Offers/offerSchedule';
import { inquirySchedule, inquiryScheduleKey, inquiryScheduleProblem, type InquirySchedule } from '@/lib/CRM/inquiries/inquirySchedule';
import OfferInquirySchedule from './OfferInquirySchedule';
import { getOfferLineDiscounts, getOfferPricingTotals } from '@/lib/CRM/Offers/offerTotals';
import { getCalculationNumber } from '@/lib/CRM/calculations/calculationNumber';
import { optimizeOfferImage } from '@/lib/optimizeOfferImage';
import { formatPhone } from '@/lib/CRM/client/phoneFormat';
import { localDatetimeStringToUTC, utcToLocalDatetimeString } from '@/lib/utils/dateTimeUtils';
import CreateClientFromSellerOffer from '@/components/crm/sellers/CreateClientFromSellerOffer';
import {
  LOCATION_BACKGROUND_BUCKET, locationSelectorLabel, offerUsesVenueBackground, offerVenue, offerVenueHint, offerVenueIds, offerVenueLabel,
  venueOutdatedOffers,
} from '@/lib/CRM/Offers/offerVenueBackground';

export interface OfferBasicInfoProps {
  offer: any;
  canEdit?: boolean;
  onUpdate: () => void;
}

// 👇 To będzie typ używany w OfferDetailPage (ref)
export interface OfferBasicInfoHandle {
  submit: () => void;
}

type OfferInfoPageSection = {
  key: string;
  title: string;
  content: string;
};

const DEFAULT_INFO_PAGE_SECTIONS: OfferInfoPageSection[] = [
  { key: 'event_details', title: 'TERMIN I MIEJSCE', content: '' },
  { key: 'pricing_source', title: 'ZAKRES I WYCENA', content: '' },
  { key: 'coordination', title: 'KONTAKT I KOORDYNACJA', content: '' },
];

const normalizeInfoPageSections = (value: unknown): OfferInfoPageSection[] => {
  const source = Array.isArray(value) ? value : [];
  return DEFAULT_INFO_PAGE_SECTIONS.map((fallback, index) => {
    const stored = source[index];
    if (!stored || typeof stored !== 'object') return { ...fallback };
    return {
      key: String((stored as any).key || fallback.key),
      title: String((stored as any).title || fallback.title),
      content: String((stored as any).content || ''),
    };
  });
};

/**
 * Termin z zapytania (u357) — zapis w zapytaniu, wspólny dla zapytania i jego ofert: to samo API co Mac
 * (`/bridge/native/v1/inquiries`, `op=workspaceSchedule`, token sesji pracownika, `x-mavinci-client: web`). Uprawnienia
 * do zapytania sprawdza serwer (osoba bez nich dostaje komunikat, a oferta się nie zapisuje).
 */
async function saveInquiryScheduleFromOffer(inquiryId: string, value: InquirySchedule) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  const response = await fetch('/bridge/native/v1/inquiries', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'workspaceSchedule', id: inquiryId, schedule: value }),
  });
  const reply = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) throw new Error(reply?.error || 'Nie udało się zapisać terminu w zapytaniu.');
}

const OfferBasicInfo = forwardRef<OfferBasicInfoHandle, OfferBasicInfoProps>(
  ({ offer, canEdit = false, onUpdate }, ref) => {
    const { showSnackbar } = useSnackbar();
    const [loading, setLoading] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [refreshCalculation, setRefreshCalculation] = useState(false);
    const [events, setEvents] = useState<any[]>([]);
    const [heroFile, setHeroFile] = useState<File | null>(null);
    const [heroPreviewUrl, setHeroPreviewUrl] = useState('');
    const [removeHero, setRemoveHero] = useState(false);
    /** „Tło ofert” miejsca wydarzenia — okładka PDF, gdy oferta nie ma własnej grafiki: podgląd, podpowiedź (lokalizacja bez
     * tła albo miejsce wpisane ręcznie — z lokalizacją do otwarcia lub powiązania) i PDF sprzed zmiany tła. */
    const [venueHero, setVenueHero] = useState<{ label: string; url: string } | null>(null);
    const [venueNote, setVenueNote] = useState<{
      hint: string | null;
      locationId: string | null;
      suggestion: { id: string; name: string } | null;
      outdated: string | null;
    } | null>(null);
    const [linkingVenue, setLinkingVenue] = useState(false);
    const [heroDragActive, setHeroDragActive] = useState(false);
    const heroDragDepth = useRef(0);
    const [eventCalculations, setEventCalculations] = useState<Array<{
      id: string;
      name: string;
      created_at: string | null;
      is_accepted: boolean;
    }>>([]);

    const legacyEventAssumptions =
      offer.event_assumptions ||
      offer.inquiry?.inquiry_details?.event_assumptions ||
      offer.inquiry?.inquiry_details?.scope ||
      '';
    const eventLocationFromRelation = typeof offer.event?.location === 'string'
      ? offer.event.location
      : offer.event?.location?.name ||
        offer.event?.location?.formatted_address ||
        offer.event?.location?.address ||
        [
          offer.event?.location?.street,
          offer.event?.location?.postal_code,
          offer.event?.location?.city,
        ].filter(Boolean).join(' ');
    const resolvedEventLocation =
      offer.event_location ||
      eventLocationFromRelation ||
      offer.inquiry?.inquiry_details?.location_text ||
      '';
    const isSellerOffer = offer.sales_channel === 'seller_portal';
    const needsTables = offerNeedsTables(offer);
    const resolvedClientType = (isSellerOffer ? (offer.portal_client_company ? 'business' : 'individual') : offer.client_type === 'individual'
      ? 'individual'
      : offer.client_type === 'business' || offer.organization_id
        ? 'business'
        : offer.contact_id
          ? 'individual'
          : 'business') as 'individual' | 'business';
    const inheritedOfferTitle = offer.event?.name
      || offer.inquiry?.title?.replace(/^Zapytanie:\s*/i, '')
      || '';
    const offerEventDate = offer.event_date
      || offer.event?.event_date
      || offer.inquiry?.inquiry_details?.termin
      || offer.inquiry?.due_date
      || '';
    const schedule = resolveOfferSchedule(offer);
    // Termin z zapytania do edycji (u357): dzień, jednodniowy / wielodniowy, godziny.
    const [scheduleDraft, setScheduleDraft] = useState<InquirySchedule>(() => inquirySchedule(offer.inquiry?.inquiry_details));

    const [formData, setFormData] = useState({
      title: offer.title || inheritedOfferTitle,
      client_type: resolvedClientType,
      organization_id: offer.organization_id || '',
      contact_id: offer.contact_id || '',
      event_id: offer.event_id || '',
      event_date: utcToLocalDatetimeString(offerEventDate),
      event_location: resolvedEventLocation,
      location_id: offer.location_id || '',
      guest_count: offer.guest_count == null ? '' : String(offer.guest_count),
      guests_per_table: String(offer.guests_per_table ?? 10),
      table_count: offer.table_count == null ? '' : String(offer.table_count),
      valid_until: String(offer.valid_until || '').slice(0, 10),
      notes: offer.notes || '',
      event_assumptions: legacyEventAssumptions,
      event_assumption_items: normalizeEventAssumptionItems(
        (Array.isArray(offer.event_assumption_items) && offer.event_assumption_items.some((item: any) => item?.value?.trim()))
          ? offer.event_assumption_items
          : offer.inquiry?.inquiry_details?.event_assumption_items,
        legacyEventAssumptions,
      ),
      event_goal: offer.event_goal || offer.inquiry?.inquiry_details?.event_goal || '',
      hero_image_alt: offer.hero_image_alt || '',
      info_page_sections: normalizeInfoPageSections(offer.info_page_sections),
      pricing_source: offer.pricing_source === 'calculation' ? 'calculation' : 'offer',
      accepted_calculation_id: offer.source_calculation_id || '',
    });
    const selectedEvent = events.find((event) => event.id === formData.event_id)
      || (formData.event_id === offer.event_id ? offer.event : null);

    useEffect(() => {
      if (isEditing) {
        fetchEvents();
      }
    }, [isEditing]);

    useEffect(() => {
      let cancelled = false;
      const loadCalculations = async () => {
        const eventId = String(formData.event_id || '').trim();
        const inquiryId = String(offer.inquiry?.id || offer.inquiry_id || '').trim();
        if (!eventId && !inquiryId) {
          setEventCalculations([]);
          return;
        }

        let query = supabase
          .from('event_calculations')
          .select('id, name, created_at, is_accepted')
          .order('created_at', { ascending: false });
        if (eventId && inquiryId) query = query.or(`event_id.eq.${eventId},inquiry_id.eq.${inquiryId}`);
        else if (eventId) query = query.eq('event_id', eventId);
        else query = query.eq('inquiry_id', inquiryId);

        const { data, error } = await query;
        if (cancelled) return;
        if (error) {
          setEventCalculations([]);
          return;
        }
        const calculations = (data || []) as Array<{
          id: string;
          name: string;
          created_at: string | null;
          is_accepted: boolean;
        }>;
        setEventCalculations(calculations);

      };
      void loadCalculations();
      return () => { cancelled = true; };
    }, [formData.event_id, offer.inquiry?.id, offer.inquiry_id, offer.source_calculation_id]);

    useEffect(() => {
      if (isEditing) return;
      setFormData({
        title: offer.title || inheritedOfferTitle,
        client_type: resolvedClientType,
        organization_id: offer.organization_id || '',
        contact_id: offer.contact_id || '',
        event_id: offer.event_id || '',
        event_date: utcToLocalDatetimeString(offerEventDate),
        event_location: resolvedEventLocation,
        location_id: offer.location_id || '',
      guest_count: offer.guest_count == null ? '' : String(offer.guest_count),
      guests_per_table: String(offer.guests_per_table ?? 10),
      table_count: offer.table_count == null ? '' : String(offer.table_count),
        valid_until: String(offer.valid_until || '').slice(0, 10),
        notes: offer.notes || '',
        event_assumptions: legacyEventAssumptions,
        event_assumption_items: normalizeEventAssumptionItems(
          (Array.isArray(offer.event_assumption_items) && offer.event_assumption_items.some((item: any) => item?.value?.trim()))
          ? offer.event_assumption_items
          : offer.inquiry?.inquiry_details?.event_assumption_items,
          legacyEventAssumptions,
        ),
        event_goal: offer.event_goal || offer.inquiry?.inquiry_details?.event_goal || '',
        hero_image_alt: offer.hero_image_alt || '',
        info_page_sections: normalizeInfoPageSections(offer.info_page_sections),
        pricing_source: offer.pricing_source === 'calculation' ? 'calculation' : 'offer',
        accepted_calculation_id: offer.source_calculation_id || '',
      });
      setScheduleDraft(inquirySchedule(offer.inquiry?.inquiry_details));
      setHeroFile(null);
      setRemoveHero(false);
      setHeroDragActive(false);
      heroDragDepth.current = 0;
    }, [offer, legacyEventAssumptions, resolvedClientType, isEditing]);

    useEffect(() => {
      let active = true;
      let objectUrl = '';

      if (heroFile) {
        objectUrl = URL.createObjectURL(heroFile);
        setHeroPreviewUrl(objectUrl);
      } else if (!removeHero && offer.hero_image_path) {
        supabase.storage
          .from('offer-template-pages')
          .createSignedUrl(offer.hero_image_path, 3600)
          .then(({ data }) => {
            if (active) setHeroPreviewUrl(data?.signedUrl || '');
          });
      } else {
        setHeroPreviewUrl('');
      }

      return () => {
        active = false;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
    }, [heroFile, offer.hero_image_path, removeHero]);

    // Bez własnej grafiki okładka PDF używa „Tła ofert” miejsca wydarzenia (`offerVenue`, jak generowanie PDF).
    useEffect(() => {
      let active = true;
      setVenueHero(null);
      setVenueNote(null);
      if (!offerUsesVenueBackground(offer) || !offer.id) return () => { active = false; };
      (async () => {
        const { data } = await supabase
          .from('offers')
          .select('event:events!event_id(location_id), inquiry:tasks!inquiry_id(inquiry_details), organization:organizations!organization_id(location_id)')
          .eq('id', offer.id)
          .maybeSingle();
        const venue = await offerVenue(supabase, { ...offerVenueIds((data || {}) as Record<string, any>), offer: offer.location_id });
        if (!active) return;
        let suggestion: { id: string; name: string } | null = null;
        const placeText = String(resolvedEventLocation || '').trim();
        if (!venue && placeText) {
          // Miejsce wpisane jak wybór z listy lokalizacji — jednoznaczne dopasowanie do powiązania jednym kliknięciem.
          const { data: locations } = await supabase.from('locations').select('id, name, city, postal_code').order('name').limit(2000);
          const wanted = placeText.toLocaleLowerCase('pl-PL');
          const matches = ((locations || []) as Array<Record<string, any>>)
            .filter((row) => locationSelectorLabel(row).trim().toLocaleLowerCase('pl-PL') === wanted);
          if (matches.length === 1) suggestion = { id: String(matches[0].id), name: String(matches[0].name || '') };
        }
        if (!active) return;
        const outdated = venue && offer.generated_pdf_url ? (await venueOutdatedOffers(supabase, [offer.id])).size > 0 : false;
        if (!active) return;
        setVenueNote({
          hint: venue ? offerVenueHint(offer, venue, '') : offerVenueHint(offer, null, placeText),
          locationId: venue?.locationId || null,
          suggestion,
          outdated: outdated && venue ? `Po wygenerowaniu PDF zmieniono „Tło ofert” lokalizacji „${venue.name}” — wygeneruj PDF ponownie, żeby okładka je uwzględniła.` : null,
        });
        if (!venue?.path) return;
        const { data: signed } = await supabase.storage.from(LOCATION_BACKGROUND_BUCKET).createSignedUrl(venue.path, 3600);
        if (active) setVenueHero({ label: offerVenueLabel(venue), url: signed?.signedUrl || '' });
      })();
      return () => { active = false; };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `offer` jako całość zmienia się przy każdym odświeżeniu karty
    }, [offer.id, offer.hero_image_path, offer.sales_channel, offer.event_id, offer.organization_id, offer.inquiry_id, offer.location_id,
      offer.generated_pdf_url, offer.last_generated_at, resolvedEventLocation]);

    /** Powiązanie miejsca wpisanego w ofercie z lokalizacją z bazy (tekst się nie zmienia). */
    const linkVenue = async (locationId: string) => {
      if (!canEdit || linkingVenue) return;
      setLinkingVenue(true);
      try {
        const { error } = await supabase.from('offers').update({ location_id: locationId }).eq('id', offer.id);
        if (error) throw error;
        showSnackbar('Miejsce oferty powiązane z lokalizacją', 'success');
        onUpdate();
      } catch (err: any) {
        showSnackbar(err?.message || 'Nie udało się powiązać miejsca z lokalizacją', 'error');
      } finally {
        setLinkingVenue(false);
      }
    };

    const selectHeroFile = (file?: File) => {
      if (!file) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        showSnackbar('Wybierz zdjęcie JPG, PNG lub WEBP', 'error');
        return;
      }
      if (file.size > 12 * 1024 * 1024) {
        showSnackbar('Zdjęcie może mieć maksymalnie 12 MB', 'error');
        return;
      }
      setHeroFile(file);
      setRemoveHero(false);
    };

    const fetchEvents = async () => {
      try {
        const { data, error } = await supabase
          .from('events')
          .select('id, name, event_date')
          .order('event_date', { ascending: false });

        if (error) throw error;
        setEvents(data || []);
      } catch (err: any) {
        console.error('Error fetching events:', err);
        showSnackbar('Błąd podczas ładowania eventów', 'error');
      }
    };

    // 👇 opakowujemy w useCallback, żeby ref miał stabilną funkcję
    const handleSave = useCallback(async () => {
      if (!canEdit || loading) return;
      try {
        if (formData.client_type === 'individual' && !formData.contact_id) {
          showSnackbar('Wybierz klienta indywidualnego', 'warning');
          return;
        }
        if (formData.client_type === 'business' && !formData.organization_id) {
          showSnackbar('Wybierz organizację', 'warning');
          return;
        }
        if (formData.pricing_source === 'calculation' && !formData.accepted_calculation_id) {
          showSnackbar('Wybierz kalkulację, która ma stanowić podstawę wyceny', 'warning');
          return;
        }

        const eventDate = schedule.fromInquiry ? offer.event_date || null : localDatetimeStringToUTC(formData.event_date);
        if (!schedule.fromInquiry && formData.event_date && !eventDate) {
          showSnackbar('Podaj prawidłowy termin eventu', 'warning');
          return;
        }

        const guestCount = formData.guest_count === '' ? null : Number(formData.guest_count);
        const tableCount = formData.table_count === '' ? null : Number(formData.table_count);
        const guestsPerTable = Number(formData.guests_per_table);
        if ((guestCount != null && (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > 100000)) || (tableCount != null && (!Number.isInteger(tableCount) || tableCount < 1 || tableCount > 100000)) || !Number.isInteger(guestsPerTable) || guestsPerTable < 1 || guestsPerTable > 100) {
          showSnackbar('Podaj poprawną liczbę osób i stołów oraz od 1 do 100 osób przy stole.', 'warning'); return;
        }
        // Termin z zapytania (u357) — tylko po zmianie, zapis w zapytaniu przed zmianą oferty.
        const inquiryKey = String(offer.inquiry?.id || offer.inquiry_id || '').trim();
        const scheduleChanged = schedule.fromInquiry && Boolean(inquiryKey)
          && inquiryScheduleKey(scheduleDraft) !== inquiryScheduleKey(inquirySchedule(offer.inquiry?.inquiry_details));
        const scheduleProblem = scheduleChanged ? inquiryScheduleProblem(scheduleDraft) : null;
        if (scheduleProblem) {
          showSnackbar(scheduleProblem, 'warning');
          return;
        }
        setLoading(true);
        if (scheduleChanged) await saveInquiryScheduleFromOffer(inquiryKey, scheduleDraft);
        const eventDateChanged = !schedule.fromInquiry && formData.event_date !== utcToLocalDatetimeString(offerEventDate);
        if (eventDateChanged) {
          // Sprawdzamy dostępność kolumny przed zmianą kalkulacji, wydarzenia lub plików.
          const { error: eventDateError } = await supabase
            .from('offers')
            .select('event_date')
            .eq('id', offer.id)
            .limit(1);
          if (eventDateError) {
            if (['PGRST204', '42703'].includes(eventDateError.code)
              && eventDateError.message.includes('event_date')) {
              throw new Error('Zapis terminu wymaga migracji 20260908160000 w Supabase (kolumna offers.event_date i odświeżenie schematu). Wpisany termin pozostaje w formularzu.');
            }
            throw eventDateError;
          }
        }

        let heroImagePath = removeHero ? null : offer.hero_image_path || null;
        if (heroFile) {
          const optimizedHeroFile = await optimizeOfferImage(heroFile, {
            maxWidth: 1800,
            maxHeight: 1800,
            quality: 0.84,
            outputType: 'image/jpeg',
          });
          const extension = optimizedHeroFile.type === 'image/png'
            ? 'png'
            : optimizedHeroFile.type === 'image/webp'
              ? 'webp'
              : 'jpg';
          heroImagePath = `offer-heroes/${offer.id}/hero-${Date.now()}.${extension}`;
          const { error: heroUploadError } = await supabase.storage
            .from('offer-template-pages')
            .upload(heroImagePath, optimizedHeroFile, {
              contentType: optimizedHeroFile.type,
              upsert: true,
            });
          if (heroUploadError) throw heroUploadError;
        }

        const { error } = await supabase
          .from('offers')
          .update({
            client_type: formData.client_type,
            pricing_source: formData.pricing_source,
            source_calculation_id: formData.pricing_source === 'calculation' ? formData.accepted_calculation_id : null,
            ...(refreshCalculation && formData.pricing_source === 'calculation' ? { calculation_snapshot: null } : {}),
            title: formData.title.trim() || null,
            organization_id:
              formData.client_type === 'business' ? formData.organization_id || null : null,
            contact_id: formData.contact_id || null,
            event_id: formData.event_id || null,
            event_date: eventDate,
            event_location: formData.event_location.trim() || null,
            // Lokalizacja wybrana z listy (miejsce okładki); wysyłana tylko po zmianie wyboru.
            ...((formData.location_id || '') !== (offer.location_id || '') ? { location_id: formData.location_id || null } : {}),
            guest_count: guestCount, guests_per_table: guestsPerTable, table_count: tableCount,
            valid_until: formData.valid_until || null,
            notes: formData.notes || '',
            hero_image_path: heroImagePath,
            hero_image_alt: heroImagePath ? formData.hero_image_alt.trim() || null : null,
            info_page_sections: formData.info_page_sections.map((section) => ({
              key: section.key,
              title: section.title.trim(),
              content: section.content.trim(),
            })),
          })
          .eq('id', offer.id)
          .select('id, event_date, event_location, valid_until')
          .single();

        if (error) throw error;

        showSnackbar('Informacje podstawowe zapisane', 'success');
        setIsEditing(false);
        onUpdate();
      } catch (err: any) {
        console.error('Error updating offer:', err);
        showSnackbar(err.message || 'Błąd podczas aktualizacji oferty', 'error');
      } finally {
        setLoading(false);
      }
    }, [canEdit, loading, eventCalculations, formData, heroFile, offer.hero_image_path, offer.id, offer.inquiry, offer.inquiry_id, offerEventDate, onUpdate,
      removeHero, schedule.fromInquiry, scheduleDraft, showSnackbar]);

    // 👇 tu udostępniamy submit() na zewnątrz
    useImperativeHandle(
      ref,
      () => ({
        submit: () => {
          if (!loading) {
            void handleSave();
          }
        },
      }),
      [handleSave, loading],
    );

    const individualContact = offer.contact;
    const businessContact = offer.contact_person || offer.contact;
    const fallbackEventContact = offer.event?.contact;
    const selectedContact = resolvedClientType === 'business'
      ? businessContact || fallbackEventContact
      : individualContact || fallbackEventContact;
    const selectedContactName = isSellerOffer
      ? offer.portal_client_name || ''
      : selectedContact?.full_name || [selectedContact?.first_name, selectedContact?.last_name].filter(Boolean).join(' ');
    const organizationName = isSellerOffer
      ? offer.portal_client_company || ''
      : offer.organization?.alias || offer.organization?.name || '';
    const contactEmail = isSellerOffer ? offer.portal_client_email : selectedContact?.email;
    // Numer z kierunkowym („+48 510 233 670”) — także zapisany wcześniej jako same cyfry (`formatPhone`).
    const contactPhone = formatPhone(isSellerOffer ? offer.portal_client_phone : selectedContact?.mobile || selectedContact?.phone);
    useEffect(() => {
      const saved = (event: Event) => {
        const detail = (event as CustomEvent).detail;
        if (detail?.offerId !== offer.id) return;
        const a = detail.audience;
        setFormData(current => ({ ...current, guest_count: a.guest_count == null ? '' : String(a.guest_count), guests_per_table: String(a.guests_per_table ?? 10), table_count: a.table_count == null ? '' : String(a.table_count) }));
        onUpdate();
      };
      window.addEventListener(OFFER_AUDIENCE_SAVED, saved);
      return () => window.removeEventListener(OFFER_AUDIENCE_SAVED, saved);
    }, [offer.id, onUpdate]);

    const editingContact = formData.client_type === 'business'
      ? offer.contact_person || offer.contact
      : offer.contact;

    const totals = getOfferPricingTotals(offer);
    const lineDiscountTotal = totals.source === 'offer' ? getOfferLineDiscounts(offer) : 0;
    const selectedPricingCalculation = offer.calculation_snapshot || eventCalculations.find((calculation) =>
      calculation.id === offer.source_calculation_id,
    );
    const usesCalculationPricing = offer.pricing_source === 'calculation';

    if (!isEditing) {
      return (
        <>
        <div data-offer-editing={isEditing} className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-light text-[#e5e4e2]">Informacje podstawowe</h2>
            {canEdit && <button type="button" onClick={() => setIsEditing(true)} className="rounded-lg bg-[#d3bb73]/10 px-3 py-2 text-sm text-[#d3bb73]">Edytuj</button>}
          </div>
          {isSellerOffer && <div className="mb-5 rounded-lg bg-[#d3bb73]/10 p-3 text-sm text-[#d3bb73]">
            Oferta z portalu sprzedawcy. Poniżej dane klienta zapisane przez sprzedawcę — nie wymagają powiązania z kartoteką CRM.
            <a href="#seller-offer-review" className="mt-2 block underline underline-offset-4">Przejdź do zapytania i akceptacji terminu / zasobów</a>
            {(!offer.contact_id || (!offer.organization_id && offer.portal_client_company)) && <CreateClientFromSellerOffer offerId={offer.id} linkedContactId={offer.contact_id} onDone={onUpdate} />}
          </div>}
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-[#e5e4e2]/60">Tytuł oferty</p>
                <p className="text-sm font-medium text-[#e5e4e2]">
                  {offer.title || inheritedOfferTitle || 'Bez tytułu'}
                </p>
                {!offer.title && inheritedOfferTitle && (
                  <p className="mt-1 text-[11px] text-[#e5e4e2]/35">Pobrany z eventu lub zapytania</p>
                )}
              </div>
            </div>
            {resolvedClientType === 'business' ? (
              <div className="flex items-start gap-3">
                <Building2 className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
                <div className="flex-1">
                  <p className="text-xs text-[#e5e4e2]/60">Organizacja</p>
                  <p className="text-sm font-medium text-[#e5e4e2]">
                    {organizationName || 'Brak organizacji'}
                  </p>
                  {!isSellerOffer && offer.organization?.alias && offer.organization?.name && (
                    <p className="mt-1 text-xs text-[#e5e4e2]/45">
                      Nazwa prawna: {offer.organization.name}
                    </p>
                  )}
                  <p className="mt-3 text-xs text-[#e5e4e2]/60">Osoba kontaktowa</p>
                  <p className="text-sm font-medium text-[#e5e4e2]">
                    {selectedContactName || 'Nie wybrano osoby kontaktowej'}
                  </p>
                  {contactEmail && (
                    <p className="mt-1 text-xs text-[#e5e4e2]/60">{contactEmail}</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3">
                <User className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
                <div className="flex-1">
                  <p className="text-xs text-[#e5e4e2]/60">Klient indywidualny</p>
                  <p className="text-sm font-medium text-[#e5e4e2]">
                    {selectedContactName || 'Brak klienta'}
                  </p>
                  {contactEmail && (
                    <p className="mt-1 text-xs text-[#e5e4e2]/60">{contactEmail}</p>
                  )}
                </div>
              </div>
            )}

            {contactPhone && (
              <div className="flex items-start gap-3">
                <Phone className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
                <div className="flex-1">
                  <p className="text-xs text-[#e5e4e2]/60">Telefon klienta</p>
                  <p className="text-sm font-medium text-[#e5e4e2]">{contactPhone}</p>
                </div>
              </div>
            )}
            {isSellerOffer && offer.description && (
              <div className="flex items-start gap-3">
                <TextQuote className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
                <div className="flex-1">
                  <p className="text-xs text-[#e5e4e2]/60">Opis od sprzedawcy</p>
                  <p className="whitespace-pre-wrap text-sm text-[#e5e4e2]">{offer.description}</p>
                </div>
              </div>
            )}
            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
              <div className="flex-1">
                <p className="text-xs text-[#e5e4e2]/60">Event / zapytanie</p>
                <p className="text-sm font-medium text-[#e5e4e2]">
                  {offer.event?.name || offer.inquiry?.title?.replace(/^Zapytanie:\s*/i, '') || (isSellerOffer ? 'Samodzielna oferta sprzedawcy — bez powiązanego eventu CRM' : '-')}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Calculator className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
              <div className="flex-1">
                <p className="mb-2 text-sm text-[#e5e4e2]">Liczba osób: {offer.guest_count ?? 'Nie ustalono'}{needsTables && offer.guest_count ? ` · stoły: ${offer.table_count ?? Math.ceil(offer.guest_count / (offer.guests_per_table || 10))} (${offer.table_count ? 'ustawiono ręcznie' : `średnio ${offer.guests_per_table || 10} osób/stół`})` : ''}</p>
                {canEdit && <button type="button" onClick={() => setIsEditing(true)} className="mb-3 text-sm text-[#d3bb73]">{offer.guest_count == null ? 'Uzupełnij liczbę osób' : 'Zmień liczbę osób'}</button>}
                <p className="text-xs text-[#e5e4e2]/60">Źródło wyceny</p>
                <p className="text-sm font-medium text-[#e5e4e2]">
                  {usesCalculationPricing ? 'Zaakceptowana kalkulacja' : 'Pozycje oferty'}
                </p>
                {usesCalculationPricing && selectedPricingCalculation && (
                  <p className="mt-1 text-xs text-[#d3bb73]">
                    {getCalculationNumber(selectedPricingCalculation.id, selectedPricingCalculation.created_at)} — {selectedPricingCalculation.name}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-start gap-3">
              <ImageIcon className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-[#e5e4e2]/60">Grafika hero oferty</p>
                <p className="text-sm font-medium text-[#e5e4e2]">
                  {isSellerOffer && offer.partner_branding_snapshot?.hotel_cover_image_url ? 'Okładka z profilu sprzedawcy' : offer.hero_image_path ? 'Indywidualna grafika tej oferty' : venueHero ? venueHero.label : 'Domyślna grafika szablonu'}
                </p>
                {offer.hero_image_path && heroPreviewUrl && (
                  <div className="mt-3 overflow-hidden rounded-xl border border-[#d3bb73]/15 bg-[#0f1118]">
                    <img
                      src={heroPreviewUrl}
                      alt={offer.hero_image_alt || 'Grafika hero oferty'}
                      className="h-44 w-full object-cover"
                    />
                  </div>
                )}
                {!offer.hero_image_path && venueHero?.url && (
                  <div className="mt-3 overflow-hidden rounded-xl border border-[#d3bb73]/15 bg-[#0f1118]">
                    <img src={venueHero.url} alt={venueHero.label} className="h-44 w-full object-cover" />
                  </div>
                )}
                {venueNote?.outdated && (
                  <p className="mt-2 text-xs text-amber-200">{venueNote.outdated}</p>
                )}
                {venueNote?.hint && (
                  <div className="mt-2 space-y-1 text-xs text-[#e5e4e2]/60">
                    <p>{venueNote.hint}</p>
                    <div className="flex flex-wrap gap-3">
                      {venueNote.locationId && (
                        <a href={`/crm/locations/${venueNote.locationId}`} className="text-[#d3bb73] hover:underline">Otwórz lokalizację</a>
                      )}
                      {venueNote.suggestion && canEdit && (
                        <button
                          type="button"
                          disabled={linkingVenue}
                          onClick={() => void linkVenue(venueNote.suggestion!.id)}
                          className="text-[#d3bb73] hover:underline disabled:opacity-50"
                        >
                          {linkingVenue ? 'Powiązywanie…' : `Powiąż z lokalizacją „${venueNote.suggestion.name}”`}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Calendar className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
              <div className="flex-1">
                <p className="text-xs text-[#e5e4e2]/60">Początek eventu</p>
                <p className="text-sm text-[#e5e4e2]">{schedule.startLabel || 'Nie ustalono'}</p>
                <p className="mt-3 text-xs text-[#e5e4e2]/60">Koniec eventu</p>
                <p className="text-sm text-[#e5e4e2]">{schedule.endLabel || 'Nie ustalono'}</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
              <div className="flex-1">
                <p className="text-xs text-[#e5e4e2]/60">Miejsce eventu</p>
                <p className="text-sm text-[#e5e4e2]">{resolvedEventLocation || '-'}</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Calendar className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
              <div className="flex-1">
                <p className="text-xs text-[#e5e4e2]/60">Ważna do</p>
                <p className="text-sm text-[#e5e4e2]">
                  {offer.valid_until
                    ? new Date(offer.valid_until).toLocaleDateString('pl-PL')
                    : '-'}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <DollarSign className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
              <div className="flex-1">
                <p className="text-xs text-[#e5e4e2]/60">Wartość oferty</p>
                <p className="text-lg font-medium text-[#d3bb73]">
                  {totals.gross.toFixed(2)} PLN
                  <span className="ml-1 text-xs font-normal text-[#e5e4e2]/40">brutto</span>
                </p>
                <div className="mt-1 space-y-0.5 text-xs text-[#e5e4e2]/50">
                  {lineDiscountTotal > 0 && (
                    <div className="text-green-400">
                      Rabaty pozycji: −{lineDiscountTotal.toFixed(2)} PLN netto
                    </div>
                  )}
                  {totals.discountAmount > 0 && (
                    <div className="text-green-400">
                      Rabat {totals.discountPercent.toFixed(2)}%{lineDiscountTotal > 0 ? ' na ofertę' : ''}: −{totals.discountAmount.toFixed(2)} PLN netto
                    </div>
                  )}
                  <div>
                    Netto: {totals.net.toFixed(2)} PLN
                  </div>
                  <div>
                    VAT ({totals.hasMixedVatRates ? 'wg stawek pozycji' : `${totals.taxPercent}%`}): {totals.taxAmount.toFixed(2)} PLN
                  </div>
                </div>
              </div>
            </div>

            {offer.last_generated_by && offer.last_generated_at && (
              <div className="flex items-start gap-3">
                <User className="mt-0.5 h-5 w-5 text-[#d3bb73]" />
                <div className="flex-1">
                  <p className="text-xs text-[#e5e4e2]/60">Ostatnio wygenerowana przez</p>
                  <p className="text-sm font-medium text-[#e5e4e2]">
                    {offer.last_generated_by_employee?.name || ''}{' '}
                    {offer.last_generated_by_employee?.surname || 'Nieznany'}
                  </p>
                  <p className="mt-1 text-xs text-[#e5e4e2]/60">
                    {new Date(offer.last_generated_at).toLocaleString('pl-PL', {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </div>
            )}

            {offer.notes && (
              <div className="border-t border-[#d3bb73]/10 pt-4">
                <p className="mb-2 text-xs text-[#e5e4e2]/60">Notatki</p>
                <p className="whitespace-pre-wrap text-sm text-[#e5e4e2]">{offer.notes}</p>
              </div>
            )}


          </div>
        </div>
        <OfferAssumptionsSection key={offer.id} offer={offer} canEdit={canEdit} onUpdate={onUpdate} />
        </>
      );
    }

    return (
      <>
      <div data-offer-editing={isEditing} className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-light text-[#e5e4e2]">Informacje podstawowe</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={loading} onClick={() => void handleSave()} className="rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#250914] disabled:opacity-50">{loading ? 'Zapisywanie…' : 'Zapisz'}</button>
            <button type="button" disabled={loading} onClick={() => { setIsEditing(false); setHeroFile(null); setRemoveHero(false); setRefreshCalculation(false); }} className="rounded-lg bg-white/5 px-4 py-2 text-sm text-[#e5e4e2] disabled:opacity-50">Anuluj</button>
          </div>
        </div>

        <fieldset disabled={loading} className="space-y-4">
          <div>
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-start gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
              <div className="min-w-0">
                <label htmlFor="offer-title" className="mb-2 block text-xs text-[#e5e4e2]/60">
                  <FileText className="mr-1 inline h-4 w-4" />Tytuł oferty
                </label>
                <input id="offer-title" type="text" value={formData.title} maxLength={180}
                  onChange={event => setFormData({ ...formData, title: event.target.value })}
                  placeholder={inheritedOfferTitle || 'Np. Obsługa techniczna konferencji'}
                  className="w-full rounded-lg border border-white/10 bg-[#0f1118] px-3 py-2.5 text-sm text-[#e5e4e2] outline-none placeholder:text-[#e5e4e2]/30 focus:border-white/20" />
              </div>
              <div className="min-w-0">
                <label htmlFor="offer-guest-count" className="mb-2 flex h-4 items-center text-xs text-[#e5e4e2]/60">Liczba osób</label>
                <input id="offer-guest-count" type="number" min={1} max={100000} step={1}
                  value={formData.guest_count} onChange={event => setFormData({ ...formData, guest_count: event.target.value })}
                  placeholder="Nie ustalono" title="Liczba uczestników do przeliczania oferty"
                  className="w-full rounded-lg border border-white/10 bg-[#0f1118] px-3 py-2.5 text-sm text-[#e5e4e2] outline-none placeholder:text-[#e5e4e2]/30 focus:border-white/20" />
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-[#e5e4e2]/40">Ten tytuł będzie widoczny na stronie oferty i na okładce generowanego PDF.</p>
          </div>
          {needsTables && <OfferAudienceFields value={formData} needsTables showGuestCount={false} onChange={counts => setFormData({ ...formData, ...counts })} />}
          <div>
            <label className="mb-2 block text-xs text-[#e5e4e2]/60">
              <Building2 className="mr-1 inline h-4 w-4" />
              Klient oferty
            </label>
            <ClientSelectorTabs
              initialClientType={formData.client_type}
              initialOrganizationId={formData.organization_id || null}
              initialContactPersonId={formData.contact_id || null}
              organizationTypeFilter={null}
              initialContact={editingContact ? {
                id: editingContact.id,
                full_name:
                  editingContact.full_name ||
                  `${editingContact.first_name || ''} ${editingContact.last_name || ''}`.trim(),
                first_name: editingContact.first_name || '',
                last_name: editingContact.last_name || '',
                email: editingContact.email || '',
                phone: editingContact.phone || editingContact.mobile || '',
                contact_type: formData.client_type === 'business' ? 'contact' : 'individual',
              } : undefined}
              onChange={(selection) => setFormData((current) => ({
                ...current,
                client_type: selection.client_type,
                organization_id: selection.organization_id || '',
                contact_id: selection.contact_person_id || '',
              }))}
            />
          </div>



          <div>
            <label className="mb-2 block text-xs text-[#e5e4e2]/60">
              <FileText className="mr-1 inline h-4 w-4" />
              Event
            </label>
            <SearchCombobox
              value={formData.event_id}
              onChange={(eventId) => setFormData(current => ({ ...current, event_id: eventId }))}
              options={(selectedEvent && !events.some(event => event.id === selectedEvent.id)
                ? [selectedEvent, ...events] : events).map(event => ({
                id: event.id,
                label: event.name || 'Event bez nazwy',
                description: event.event_date
                  ? new Date(event.event_date).toLocaleDateString('pl-PL') : undefined,
              }))}
              placeholder="Wyszukaj event po nazwie lub dacie…"
              ariaLabel="Event"
              emptyLabel="Brak pasujących eventów"
              disabled={loading}
            />
          </div>

          {schedule.fromInquiry ? <OfferInquirySchedule value={scheduleDraft} onChange={setScheduleDraft} disabled={loading} /> : (
          <div>
            <label htmlFor="offer-event-date" className="mb-2 flex items-center gap-2 text-xs text-[#e5e4e2]/60">
              <Calendar className="h-4 w-4 text-[#d3bb73]" />
              Początek eventu
            </label>
            <input
              id="offer-event-date"
              type="datetime-local"
              value={formData.event_date}
              onChange={(event) => setFormData((current) => ({ ...current, event_date: event.target.value }))}
              disabled={loading}
              className="w-full rounded-lg border border-white/10 bg-[#0f1118] px-3 py-2.5 text-sm text-[#e5e4e2] outline-none focus:ring-2 focus:ring-[#d3bb73]/20 disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p className="mt-1.5 text-[11px] leading-5 text-[#e5e4e2]/45">
              Termin zapisuje się w tej ofercie i jest używany w jej PDF. Nie zmienia terminu powiązanego eventu.
            </p>
          </div>
          )}

          <div className="rounded-xl border border-[#d3bb73]/15 bg-[#0f1118] p-4">
            <label className="mb-2 flex items-center gap-2 text-xs text-[#e5e4e2]/60">
              <Calculator className="h-4 w-4 text-[#d3bb73]" />
              Źródło wyceny w ofercie
            </label>
            <select
              value={formData.pricing_source}
              onChange={(event) => setFormData({
                ...formData,
                pricing_source: event.target.value,
                accepted_calculation_id: event.target.value === 'calculation'
                  ? formData.accepted_calculation_id || eventCalculations.find((calculation) => calculation.is_accepted)?.id || eventCalculations[0]?.id || ''
                  : '',
              })}
              className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#090b13] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
            >
              <option value="offer">Wycena wynika z pozycji oferty</option>
              <option value="calculation" disabled={eventCalculations.length === 0}>
                Wycena wynika z zaakceptowanej kalkulacji
              </option>
            </select>

            {formData.pricing_source === 'calculation' && offer.source_calculation_id && <label className="my-3 block text-xs text-[#e5e4e2]/70"><input type="checkbox" checked={refreshCalculation} onChange={e => setRefreshCalculation(e.target.checked)} className="mr-2" />Zastąp zapisaną wycenę aktualną wersją kalkulacji przy zapisie tej oferty</label>}
            {formData.pricing_source === 'calculation' && (
              <div className="mt-3">
                <label className="mb-1.5 block text-xs text-[#d3bb73]">Kalkulacja stanowiąca integralną część oferty</label>
                <select
                  value={formData.accepted_calculation_id}
                  onChange={(event) => setFormData({ ...formData, accepted_calculation_id: event.target.value })}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#090b13] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                >
                  <option value="">Wybierz kalkulację</option>
                  {eventCalculations.map((calculation) => (
                    <option key={calculation.id} value={calculation.id}>
                      {getCalculationNumber(calculation.id, calculation.created_at)} — {calculation.name}
                    </option>
                  ))}
                </select>
                <p className="mt-2 text-[11px] leading-5 text-[#e5e4e2]/40">
                  Przy wyborze kalkulacji oferta zachowa jej własną wersję. Późniejsze zmiany kalkulacji nie zmienią tej oferty.
                </p>
              </div>
            )}

            {eventCalculations.length === 0 && (
              <p className="mt-2 text-[11px] text-[#e5e4e2]/35">
                Brak kalkulacji powiązanych z tym eventem lub zapytaniem.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-[#d3bb73]/15 bg-[#0f1118] p-4">
            <label className="mb-2 flex items-center gap-2 text-xs text-[#e5e4e2]/60">
              <ImageIcon className="h-4 w-4 text-[#d3bb73]" />
              Indywidualna grafika hero oferty
            </label>
            <p className="mb-3 text-[11px] leading-5 text-[#e5e4e2]/40">
              Po wgraniu zastąpi grafikę hero ustawioną w szablonie i tło lokalizacji eventu tylko dla tej oferty.
            </p>
            <label
              className={`relative flex min-h-40 cursor-pointer items-center justify-center overflow-hidden rounded-xl border-2 border-dashed transition-all duration-150 ${
                heroDragActive
                  ? 'scale-[1.01] border-[#d3bb73] bg-[#d3bb73]/15 shadow-[0_0_0_4px_rgba(211,187,115,0.12)]'
                  : 'border-[#d3bb73]/25 bg-[#090b13] hover:border-[#d3bb73]/55'
              }`}
              onDragEnter={(event) => {
                event.preventDefault();
                event.stopPropagation();
                heroDragDepth.current += 1;
                setHeroDragActive(true);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = 'copy';
                setHeroDragActive(true);
              }}
              onDragLeave={(event) => {
                event.preventDefault();
                event.stopPropagation();
                heroDragDepth.current = Math.max(0, heroDragDepth.current - 1);
                if (heroDragDepth.current === 0) setHeroDragActive(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                heroDragDepth.current = 0;
                setHeroDragActive(false);
                selectHeroFile(event.dataTransfer.files?.[0]);
              }}
            >
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(event) => selectHeroFile(event.target.files?.[0])}
              />
              {heroPreviewUrl && !removeHero ? (
                <img
                  src={heroPreviewUrl}
                  alt={formData.hero_image_alt || 'Podgląd grafiki hero oferty'}
                  className="h-52 w-full object-cover"
                />
              ) : (
                <div className="px-6 py-8 text-center">
                  <Upload className="mx-auto h-9 w-9 text-[#d3bb73]/55" />
                  <p className="mt-3 text-sm text-[#e5e4e2]/70">Kliknij, aby wybrać zdjęcie</p>
                  <p className="mt-1 text-xs text-[#e5e4e2]/35">JPG, PNG lub WEBP, maks. 12 MB</p>
                </div>
              )}
              {heroDragActive && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#090b13]/90 backdrop-blur-[2px]">
                  <div className="text-center">
                    <Upload className="mx-auto h-11 w-11 animate-bounce text-[#d3bb73]" />
                    <p className="mt-3 text-base font-medium text-[#f3e7bd]">Upuść zdjęcie tutaj</p>
                    <p className="mt-1 text-xs text-[#e5e4e2]/60">Zdjęcie zostanie użyte jako hero tej oferty</p>
                  </div>
                </div>
              )}
            </label>

            {(heroPreviewUrl || offer.hero_image_path) && !removeHero && (
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs text-green-300">
                  {heroFile ? 'Nowa grafika zostanie zapisana z ofertą' : 'Ta oferta ma własną grafikę hero'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setHeroFile(null);
                    setRemoveHero(true);
                  }}
                  className="text-xs text-red-300 hover:text-red-200"
                >
                  Przywróć grafikę szablonu
                </button>
              </div>
            )}

            <div className="mt-3">
              <label className="mb-1.5 block text-xs text-[#e5e4e2]/55">Opis zdjęcia</label>
              <input
                type="text"
                value={formData.hero_image_alt}
                onChange={(event) => setFormData({ ...formData, hero_image_alt: event.target.value })}
                className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#090b13] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                placeholder="np. Hotel i centrum konferencyjne klienta"
              />
            </div>
          </div>



          <div>
            <label className="mb-2 block text-xs text-[#e5e4e2]/60">
              <MapPin className="mr-1 inline h-4 w-4" />
              Miejsce eventu
            </label>
            <LocationSelector
              allowFreeText
              value={formData.event_location}
              onChange={(value, location) => setFormData({ ...formData, event_location: value, location_id: location?.id || '' })}
              placeholder="Wyszukaj miejsce lub wpisz własną lokalizację..."
            />
            <p className="mt-1 text-[11px] text-[#e5e4e2]/40">
              Ta lokalizacja pojawi się na pierwszej stronie oferty. Miejsce wybrane z listy lokalizacji daje też okładce jego „Tło ofert”.
            </p>
          </div>

          <div>
            <label className="mb-2 block text-xs text-[#e5e4e2]/60">
              <Calendar className="mr-1 inline h-4 w-4" />
              Ważna do
            </label>
            <input
              type="date"
              value={formData.valid_until}
              onChange={(e) => setFormData({ ...formData, valid_until: e.target.value })}
              className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1118] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
            />
          </div>



          {formData.info_page_sections.some((section, index) => section.content.trim()
            || section.title !== DEFAULT_INFO_PAGE_SECTIONS[index].title) && (
          <details className="rounded-xl bg-white/[0.025] p-4">
            <summary className="cursor-pointer text-xs text-[#e5e4e2]/65">Zapisane dodatkowe warunki ze starszej wersji</summary>
            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#d3bb73]" />
              <div>
                <p className="text-xs font-medium text-[#e5e4e2]/75">Zachowane indywidualne ustalenia</p>
                <p className="mt-1 text-[11px] leading-5 text-[#e5e4e2]/40">
                  Wcześniej zapisane warunki pozostają w PDF. Nowe założenia edytuj w trzech kartach powyżej. Puste dodatkowe karty nie będą drukowane.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              {formData.info_page_sections.map((section, index) => (
                <div key={section.key} className="rounded-lg border border-[#d3bb73]/10 bg-[#090b13] p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#6b0024] text-[11px] font-medium text-[#f3e7bd]">
                      {String(index + 3).padStart(2, '0')}
                    </span>
                    <input
                      type="text"
                      value={section.title}
                      onChange={(event) => setFormData((current) => ({
                        ...current,
                        info_page_sections: current.info_page_sections.map((item, itemIndex) => (
                          itemIndex === index ? { ...item, title: event.target.value } : item
                        )),
                      }))}
                      className="min-w-0 flex-1 rounded-md border border-[#d3bb73]/15 bg-[#121625] px-3 py-2 text-xs font-medium uppercase tracking-wide text-[#d3bb73] outline-none focus:border-[#d3bb73]/50"
                    />
                  </div>
                  <textarea
                    rows={3}
                    value={section.content}
                    onChange={(event) => setFormData((current) => ({
                      ...current,
                      info_page_sections: current.info_page_sections.map((item, itemIndex) => (
                        itemIndex === index ? { ...item, content: event.target.value } : item
                      )),
                    }))}
                    className="w-full resize-y rounded-md border border-[#d3bb73]/15 bg-[#121625] px-3 py-2 text-sm leading-relaxed text-[#e5e4e2] outline-none focus:border-[#d3bb73]/50"
                    placeholder="Dodatkowe ustalenie ze starszej oferty. Puste pole nie będzie drukowane."
                  />
                </div>
              ))}
            </div>
          </details>)}



          <div>
            <label className="mb-2 block text-xs text-[#e5e4e2]/60">Notatki</label>
            <textarea
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              rows={4}
              className="w-full resize-none rounded-lg border border-[#d3bb73]/20 bg-[#0f1118] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
              placeholder="Dodaj notatki..."
            />
          </div>


        </fieldset>
      </div>
      <OfferAssumptionsSection key={offer.id} offer={offer} canEdit={canEdit} onUpdate={onUpdate} previewGuestCount={formData.guest_count} />
      </>
    );
  },
);

OfferBasicInfo.displayName = 'OfferBasicInfo';

export default OfferBasicInfo;
