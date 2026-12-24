'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  ChevronRight,
  ChevronLeft,
  Check,
  Calendar,
  FileText,
  Package,
  Users,
  Truck,
  Wrench,
  Building2,
  MapPin,
  DollarSign,
  AlertCircle,
  Plus,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import LocationSelector from './LocationSelector';
import { EventRoomSelector } from './locations/EventRoomSelector';
import OfferWizard from '../../app/(crm)/crm/offers/[id]/components/OfferWizzard/OfferWizard';
import { EquipmentStep, TeamStep } from './EventWizardSteps';
import ParticipantsAutocomplete from './ParticipantsAutocomplete';
import { ClientType } from '@/app/(crm)/crm/clients/type';
import { utcToLocalDatetimeString, localDatetimeStringToUTC } from '@/lib/utils/dateTimeUtils';
import { useEventEquipment } from '@/app/(crm)/crm/events/hooks/useEventEquipment';
import { useEmployees } from '@/app/(crm)/crm/employees/hooks/useEmployees';
import { useEventTeam } from '@/app/(crm)/crm/events/hooks/useEventTeam';
import { useCreateEventMutation, eventsApi } from '@/app/(crm)/crm/events/store/api/eventsApi';
import { useDispatch } from 'react-redux';
import { eventStatusLabels } from '@/app/(crm)/crm/events/[id]/components/tabs/EventsDetailsTab/EventDetailsAction';
import { OrganizationSearchSelect } from './events/wizard/OrganizationSearchSelect';
import { SearchSelect } from './events/wizard/SearchSelect';
import CompanySelector from './CompanySelector';
import { categoryCompanyHint, categoryCompanyRule, type EventCategoryCompanyRow } from '@/lib/CRM/events/categoryCompany';
import SpecialDayNotice from './SpecialDayNotice';
import {
  eventWizardSchema, eventContactSchema, getValidationErrors, eventSaveError,
  type ValidatedEventDetails,
} from '@/lib/CRM/events/eventWizardValidation';

const buildEventEquipmentRows = (selectedEquipment: any[], eventId: string) => {
  const mapped = (selectedEquipment ?? [])
    .map((eq: any) => {
      const type = eq.type || (eq.kit_id ? 'kit' : eq.cable_id ? 'cable' : 'item');

      const base = {
        event_id: eventId,
        quantity: Number(eq.quantity ?? 1),
        status: eq.status ?? 'reserved',
        notes: eq.notes ?? null,
        auto_added: !!eq.auto_added,
        offer_id: eq.offer_id ?? null,
      };

      if (type === 'kit') {
        return {
          ...base,
          equipment_id: null,
          cable_id: null,
          kit_id: eq.kit_id ?? eq.id ?? null,
        };
      }

      if (type === 'cable') {
        return {
          ...base,
          equipment_id: null,
          kit_id: null,
          cable_id: eq.cable_id ?? eq.id ?? null,
        };
      }

      // default: item
      return {
        ...base,
        kit_id: null,
        cable_id: null,
        equipment_id: eq.equipment_id ?? eq.id ?? null,
      };
    })
    // usuń ew. rekordy, które nie mają żadnego id (żeby nie waliło constraintem / nullami)
    .filter((r) => !!(r.equipment_id || r.kit_id || r.cable_id));

  // 2) deduplikacja w tej samej paczce (to też potrafi powodować błąd 21000)
  const seen = new Set<string>();
  const unique: any[] = [];

  for (const r of mapped) {
    const key = r.equipment_id
      ? `item:${r.equipment_id}`
      : r.kit_id
        ? `kit:${r.kit_id}`
        : `cable:${r.cable_id}`;

    if (!seen.has(key)) {
      seen.add(key);
      unique.push(r);
    }
  }

  return unique;
};

interface EventWizardProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialOrganizationId?: string;
  initialContactId?: string;
  initialDate?: Date;
  initialClientType?: ClientType | null;
}

interface Organization {
  id: string;
  name: string;
  alias?: string | null;
  business_type?: string | null;
  /** Lokalizacja przypisana do organizacji (hotel — miejsce wydarzeń). */
  location?: { id: string; name: string | null; city: string | null; postal_code: string | null } | null;
}

/** Tekst pola „Lokalizacja” jak `LocationSelector.handleSelectLocation`. */
const venueLabel = (location: NonNullable<Organization['location']>) =>
  `${location.name ?? ''}${location.city ? ', ' + location.city : ''}${location.postal_code ? ', ' + location.postal_code : ''}`;

interface Contact {
  contact_type: string;
  id: string;
  full_name: string;
  organization_ids: string[];
}

interface EventCategory extends EventCategoryCompanyRow {
  id: string;
  name: string;
  color: string;
  icon_name?: string;
}

export default function EventWizard({
  isOpen,
  onClose,
  onSuccess,
  initialOrganizationId = '',
  initialContactId = '',
  initialDate,
  initialClientType,
}: EventWizardProps) {
  const { showSnackbar } = useSnackbar();
  const dispatch = useDispatch();
  const [currentStep, setCurrentStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [validationSubmitted, setValidationSubmitted] = useState(false);
  const [contactSubmitted, setContactSubmitted] = useState(false);
  const [contactSaving, setContactSaving] = useState(false);
  const [saveError, setSaveError] = useState<ReturnType<typeof eventSaveError> | null>(null);
  const detailsRef = useRef<HTMLFieldSetElement>(null);
  const saveInFlight = useRef(false);
  /** Lokalizacja wpisana sama z hotelu-klienta — ręcznie wybrana zostaje przy zmianie klienta, wpisana sama znika. */
  const autoLocation = useRef<string | null>(null);
  const contactInFlight = useRef(false);
  const [createdEventId, setCreatedEventId] = useState<string | null>(null);
  const [currentEmployeeId, setCurrentEmployeeId] = useState<string | null>(null);
  const { addEmployee } = useEventTeam(createdEventId || '', isOpen && Boolean(createdEventId));
  const [createEventMutation] = useCreateEventMutation();

  const { list: employeesList } = useEmployees({ activeOnly: true });

  // Krok 1: Szczegóły eventu
  const [eventData, setEventData] = useState({
    name: '',
    organization_id: initialOrganizationId,
    contact_person_id: initialContactId,
    category_id: '',
    event_date: initialDate ? utcToLocalDatetimeString(initialDate.toISOString()) : '',
    event_end_date: '',
    location: '',
    budget: '',
    description: '',
    status: 'inquiry',
    location_id: '' as string | null,
    location_room_ids: [] as string[],
    stage_room_id: null as string | null,
    my_company_id: '',
  });

  const [clientType, setClientType] = useState<ClientType | ''>(initialClientType === 'company' ? 'business' : initialClientType || '');
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [filteredContacts, setFilteredContacts] = useState<Contact[]>([]);
  const [categories, setCategories] = useState<EventCategory[]>([]);
  /** Nazwy marek do podpowiedzi „Eventy z kategorii … zawsze realizuje …”. */
  const [categoryCompanyNames, setCategoryCompanyNames] = useState<Record<string, string>>({});
  const [showNewContactForm, setShowNewContactForm] = useState(false);
  const [newContact, setNewContact] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
  });
  const [participants, setParticipants] = useState<any[]>([]);

  const pendingContact = showNewContactForm && Object.values(newContact).some((value) => value.trim());
  const validationContext = { statuses: Object.keys(eventStatusLabels), pendingContact };
  const fieldErrors = useMemo<Record<string, string>>(() => validationSubmitted
    ? getValidationErrors(eventWizardSchema, { ...eventData, clientType }, {
        statuses: Object.keys(eventStatusLabels), pendingContact,
      })
    : {}, [validationSubmitted, eventData, clientType, pendingContact]);
  const contactErrors = useMemo<Record<string, string>>(() => contactSubmitted
    ? getValidationErrors(eventContactSchema, newContact) : {}, [contactSubmitted, newContact]);

  useEffect(() => { setSaveError(null); }, [eventData, clientType]);

  const focusField = (field: string) => {
    requestAnimationFrame(() => {
      const target = detailsRef.current?.querySelector<HTMLElement>(`[data-event-field="${field}"]`);
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const control = target?.matches('input, select, textarea, button')
        ? target : target?.querySelector<HTMLElement>('input, select, textarea, button');
      (control || target)?.focus({ preventScroll: true });
    });
  };
  const inputProps = (field: string, label: string) => ({
    'data-event-field': field,
    'aria-label': label,
    'aria-invalid': !!fieldErrors[field],
    'aria-describedby': fieldErrors[field] ? `event-error-${field}` : undefined,
  });
  const fieldError = (field: string) => fieldErrors[field]
    ? <p id={`event-error-${field}`} className="mt-1 text-sm text-red-300">{fieldErrors[field]}</p>
    : null;
  const contactInputProps = (field: string, label: string) => ({
    'data-event-field': `contact-${field}`,
    'aria-label': label,
    'aria-invalid': !!contactErrors[field],
    'aria-describedby': contactErrors[field] ? `contact-error-${field}` : undefined,
  });
  const contactError = (field: string) => contactErrors[field]
    ? <p id={`contact-error-${field}`} className="mt-1 text-sm text-red-300">{contactErrors[field]}</p>
    : null;

  // Krok 2: Oferta (opcjonalnie)
  const [createOffer, setCreateOffer] = useState(false);
  const [showOfferWizard, setShowOfferWizard] = useState(false);
  const [offerData, setOfferData] = useState({
    offer_number: '',
    valid_until: '',
    notes: '',
  });

  // Krok 3: Sprzęt (opcjonalnie)
  const [assignEquipment, setAssignEquipment] = useState(false);
  const [selectedEquipment, setSelectedEquipment] = useState<any[]>([]);
  const [equipmentList, setEquipmentList] = useState<any[]>([]);
  const [relatedEventIds, setRelatedEventIds] = useState<string[]>([]);

  // Krok 4: Zespół (opcjonalnie)
  const [assignTeam, setAssignTeam] = useState(false);
  const [selectedEmployees, setSelectedEmployees] = useState<any[]>([]);

  // Krok 5: Logistyka (opcjonalnie)
  const [assignVehicles, setAssignVehicles] = useState(false);
  const [selectedVehicles, setSelectedVehicles] = useState<any[]>([]);
  const [vehiclesList, setVehiclesList] = useState<any[]>([]);

  // Krok 6: Podwykonawcy (opcjonalnie)
  const [assignSubcontractors, setAssignSubcontractors] = useState(false);
  const [selectedSubcontractors, setSelectedSubcontractors] = useState<any[]>([]);
  const [subcontractorsList, setSubcontractorsList] = useState<any[]>([]);

  const { addEquipment } = useEventEquipment(createdEventId as string);

  const steps = [
    { id: 1, name: 'Szczegóły', icon: Calendar, required: true },
    { id: 2, name: 'Oferta', icon: FileText, required: false },
    { id: 3, name: 'Sprzęt', icon: Package, required: false },
    // { id: 4, name: 'Zespół', icon: Users, required: false },
    // { id: 5, name: 'Logistyka', icon: Truck, required: false },
    // { id: 6, name: 'Podwykonawcy', icon: Wrench, required: false },
  ];

  useEffect(() => {
    if (isOpen) {
      fetchOrganizations();
      fetchContacts();
      fetchCategories();
    }
  }, [isOpen]);

  useEffect(() => {
    if (initialDate) {
      setEventData((prev) => ({
        ...prev,
        event_date: utcToLocalDatetimeString(initialDate.toISOString()),
      }));
    }
  }, [initialDate]);

  useEffect(() => {
    if (clientType === 'business' && eventData.organization_id) {
      const filtered = contacts.filter((c) =>
        c.organization_ids.includes(eventData.organization_id),
      );
      setFilteredContacts(filtered);

      // Auto-select jeśli tylko jedna osoba kontaktowa
      if (filtered.length === 1 && !eventData.contact_person_id) {
        setEventData((prev) => ({ ...prev, contact_person_id: filtered[0].id }));
      }
    } else if (clientType === 'individual') {
      // Dla klienta indywidualnego - kontakty bez organizacji
      const filtered = contacts.filter(
        (c) => c.organization_ids.length === 0 || c.contact_type === 'individual' || c.id === initialContactId,
      );
      setFilteredContacts(filtered);
    } else {
      setFilteredContacts(contacts);
    }
  }, [eventData.organization_id, contacts, clientType]);

  /**
   * Hotel jako klient: jego lokalizacja od razu w polu „Lokalizacja” (tam odbywa się prawie każde wydarzenie). Lokalizacja
   * wybrana ręcznie zostaje; wpisana sama znika przy zmianie klienta na innego niż hotel.
   */
  const withVenue = (list: Organization[], prev: typeof eventData, organizationId: string): typeof eventData => {
    const automatic = (!prev.location_id && !prev.location) || (Boolean(prev.location_id) && prev.location_id === autoLocation.current);
    if (!automatic) return prev;
    const organization = list.find((entry) => entry.id === organizationId);
    const venue = organization?.business_type === 'hotel' && organization.location?.id ? organization.location : null;
    if (venue) {
      autoLocation.current = venue.id;
      if (prev.location_id === venue.id) return prev;
      return { ...prev, location: venueLabel(venue), location_id: venue.id, location_room_ids: [], stage_room_id: null };
    }
    if (!prev.location_id) return prev;
    autoLocation.current = null;
    return { ...prev, location: '', location_id: null, location_room_ids: [], stage_room_id: null };
  };

  const fetchOrganizations = async () => {
    const { data } = await supabase
      .from('organizations')
      .select('id, name, alias, business_type, location:locations(id, name, city, postal_code)')
      .order('name');
    if (data) {
      const list = data as unknown as Organization[];
      setOrganizations(list);
      // Klient z karty kontaktu (hotel) — jego lokalizacja od razu w kreatorze.
      setEventData((prev) => (prev.organization_id ? withVenue(list, prev, prev.organization_id) : prev));
    }
  };

  const fetchCurrentEmployee = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.user?.id) return;

    const { data, error } = await supabase
      .from('employees')
      .select('id')
      .eq('auth_user_id', session.user.id)
      .maybeSingle();

    if (error) {
      console.error('fetchCurrentEmployee error:', error);
      return;
    }

    setCurrentEmployeeId(data?.id ?? null);
  };

  useEffect(() => {
    if (isOpen) {
      fetchOrganizations();
      fetchContacts();
      fetchCategories();
      fetchCurrentEmployee();
    }
  }, [isOpen]);

  const fetchContacts = async () => {
    const { data, error } = await supabase
      .from('contacts')
      .select(
        `
        id,
        full_name,
        contact_type,
        contact_organizations(
          organization_id,
          is_primary,
          is_current
        )
      `,
      )
      .order('full_name');

    if (error) {
      setContacts([]);
      showSnackbar(
        'Nie udało się wczytać kontaktów i ich organizacji. Otwórz kreator ponownie.',
        'error',
      );
      return;
    }

    if (data) {
      const mappedContacts = data.map((contact) => ({
        ...contact,
        // Kontakt może jednocześnie reprezentować kilka organizacji.
        organization_ids: Array.from(
          new Set(
            (contact.contact_organizations || [])
              .filter((relation) => relation.is_current === true)
              .map((relation) => relation.organization_id),
          ),
        ),
      }));
      setContacts(mappedContacts);
    }
  };

  const fetchCategories = async () => {
    const [{ data }, { data: companies }] = await Promise.all([
      supabase.from('event_categories').select('*').order('name'),
      supabase.from('my_companies').select('id, name'),
    ]);
    if (data) setCategories(data);
    if (companies) setCategoryCompanyNames(Object.fromEntries(companies.map((company) => [String(company.id), String(company.name)])));
  };

  const fetchEquipment = async () => {
    const { data } = await supabase
      .from('equipment_items')
      .select('id, name, brand, model, thumbnail_url, warehouse_category_id')
      .order('name');
    if (data) setEquipmentList(data);
  };

  const loadEquipmentFromOffer = async () => {
    if (!createdEventId) return;

    try {
      // Pobierz ofertę dla tego eventu
      const { data: offer } = await supabase
        .from('offers')
        .select('id, total_amount')
        .eq('event_id', createdEventId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!offer) return;

      // Zaktualizuj budżet eventu z oferty
      if (offer.total_amount) {
        await supabase
          .from('events')
          .update({ budget: offer.total_amount })
          .eq('id', createdEventId);

        setEventData((prev) => ({ ...prev, budget: offer.total_amount.toString() }));
      }

      // Pobierz pozycje z oferty (offer_items)
      const { data: offerItems } = await supabase
        .from('offer_items')
        .select('id, name, quantity, product_id')
        .eq('offer_id', offer.id);

      if (!offerItems || offerItems.length === 0) {
        showSnackbar('Budżet zaktualizowany z oferty', 'success');
        return;
      }

      // Pobierz sprzęt przypisany do produktów z oferty
      const productIds = offerItems
        .map((item) => item.product_id)
        .filter((id): id is string => !!id);

      if (productIds.length === 0) {
        showSnackbar('Budżet zaktualizowany z oferty', 'success');
        return;
      }

      // Pobierz sprzęt z offer_product_equipment dla wszystkich produktów
      const { data: productEquipment, error: eqError } = await supabase
        .from('offer_product_equipment')
        .select('equipment_item_id, equipment_kit_id, quantity, notes')
        .in('product_id', productIds);

      if (eqError) throw eqError;

      if (productEquipment && productEquipment.length > 0) {
        // NIE WSTAWIAMY - sprzęt zostanie dodany automatycznie przez sync_offer_equipment_to_event
        // Tylko przygotowujemy dane do wyświetlenia w UI

        // Pobierz szczegóły sprzętu do wyświetlenia
        const equipmentIds = productEquipment
          .map((eq) => eq.equipment_item_id)
          .filter((id): id is string => !!id);
        const kitIds = productEquipment
          .map((eq) => eq.equipment_kit_id)
          .filter((id): id is string => !!id);

        let equipmentDetails: any[] = [];
        let kitDetails: any[] = [];

        if (equipmentIds.length > 0) {
          const { data: eqData } = await supabase
            .from('equipment_items')
            .select('id, name, thumbnail_url')
            .in('id', equipmentIds);
          equipmentDetails = eqData || [];
        }

        if (kitIds.length > 0) {
          const { data: kitData } = await supabase
            .from('equipment_kits')
            .select('id, name, thumbnail_url')
            .in('id', kitIds);
          kitDetails = kitData || [];
        }

        // Zaktualizuj state selectedEquipment
        const mappedEquipment = productEquipment
          .map((eq) => {
            if (eq.equipment_item_id) {
              const detail = equipmentDetails.find((d) => d.id === eq.equipment_item_id);
              return {
                id: eq.equipment_item_id,
                name: detail?.name || 'Sprzęt',
                thumbnail_url: detail?.thumbnail_url,
                quantity: eq.quantity,
                type: 'item',
                auto_added: true, // FLAG: Sprzęt z oferty - już zsynchronizowany
                offer_id: offer.id,
              };
            } else if (eq.equipment_kit_id) {
              const detail = kitDetails.find((d) => d.id === eq.equipment_kit_id);
              return {
                id: eq.equipment_kit_id,
                name: detail?.name || 'Zestaw',
                thumbnail_url: detail?.thumbnail_url,
                quantity: eq.quantity,
                type: 'kit',
                auto_added: true, // FLAG: Sprzęt z oferty - już zsynchronizowany
                offer_id: offer.id,
              };
            }
            return null;
          })
          .filter(Boolean);

        setSelectedEquipment(mappedEquipment);
        setAssignEquipment(true);

        showSnackbar(
          `Zaimportowano ${productEquipment.length} pozycji sprzętu z oferty`,
          'success',
        );
      } else {
        showSnackbar('Budżet zaktualizowany z oferty', 'success');
      }
    } catch (err: any) {
      showSnackbar('Błąd podczas ładowania sprzętu z oferty: ' + err.message, 'error');
    }
  };

  const fetchVehicles = async () => {
    const { data } = await supabase
      .from('vehicles')
      .select('*')
      .eq('status', 'available')
      .order('name');
    if (data) setVehiclesList(data);
  };

  const fetchSubcontractors = async () => {
    const { data } = await supabase
      .from('subcontractors')
      .select('*')
      .eq('is_active', true)
      .order('name');
    if (data) setSubcontractorsList(data);
  };

  const handleCreateContact = async () => {
    if (contactInFlight.current || saveInFlight.current) return;
    setContactSubmitted(true);
    const errors = getValidationErrors(eventContactSchema, newContact);
    if (Object.keys(errors).length) {
      focusField(`contact-${Object.keys(errors)[0]}`);
      return;
    }
    const validated = eventContactSchema.validateSync(newContact);
    contactInFlight.current = true;
    setContactSaving(true);
    try {
      const contactData: any = {
        first_name: validated.first_name,
        last_name: validated.last_name,
        email: validated.email || null,
        phone: validated.phone || null,
        contact_type: clientType === 'individual' ? 'individual' : 'contact',
      };

      const { data: newContactData, error } = await supabase
        .from('contacts')
        .insert([contactData])
        .select()
        .single();

      if (error) throw error;

      if (clientType === 'business' && eventData.organization_id) {
        const { error: orgError } = await supabase.from('contact_organizations').insert([
          {
            contact_id: newContactData.id,
            organization_id: eventData.organization_id,
            is_current: true,
            is_primary: true,
          },
        ]);

        if (orgError) throw orgError;
      }

      await fetchContacts();
      setEventData({ ...eventData, contact_person_id: newContactData.id });
      setShowNewContactForm(false);
      setNewContact({ first_name: '', last_name: '', email: '', phone: '' });
      setContactSubmitted(false);
      showSnackbar('Osoba kontaktowa dodana!', 'success');
    } catch (err: any) {
      console.error('Error creating contact:', err);
      showSnackbar('Nie udało się zapisać osoby kontaktowej. Dane pozostają w formularzu.', 'error');
    } finally {
      contactInFlight.current = false;
      setContactSaving(false);
    }
  };

  const handleNext = async () => {
    if (saveInFlight.current || contactInFlight.current || loading) return;
    if (currentStep === 1) {
      setValidationSubmitted(true);
      setSaveError(null);
      const values = { ...eventData, clientType };
      const errors = getValidationErrors(eventWizardSchema, values, validationContext);
      if (Object.keys(errors).length) {
        focusField(Object.keys(errors)[0]);
        return;
      }
      const validated = eventWizardSchema.validateSync(values, { context: validationContext });
      saveInFlight.current = true;
      try {
        if (createdEventId) await updateEvent(validated);
        else await createEvent(validated);
      } finally {
        saveInFlight.current = false;
      }
    } else if (currentStep === steps.length) {
      await finishWizard();
    } else {
      setCurrentStep(currentStep + 1);
      loadStepData(currentStep + 1);
    }
  };

  const handleBack = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleSkip = () => {
    if (currentStep < steps.length) {
      setCurrentStep(currentStep + 1);
      loadStepData(currentStep + 1);
    } else {
      finishWizard();
    }
  };

  const loadStepData = (step: number) => {
    switch (step) {
      case 3:
        if (!equipmentList.length) fetchEquipment();
        break;
      // case 4:
      //   if (!employeesList.length) {
      //   }
      //   break;
      // case 5:
      //   if (!vehiclesList.length) fetchVehicles();
      //   break;
      // case 6:
      //   if (!subcontractorsList.length) fetchSubcontractors();
      //   break;
    }
  };

  const createEvent = async (validated: ValidatedEventDetails) => {
    setLoading(true);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user?.id) {
        throw { code: 'AUTH_REQUIRED', message: 'Brak aktywnej sesji użytkownika' };
      }

      const { data: currentEmployee, error: employeeError } = await supabase
        .from('employees')
        .select('id, auth_user_id, role, permissions')
        .eq('auth_user_id', session.user.id)
        .maybeSingle();

      if (employeeError) {
        throw employeeError;
      }

      if (!currentEmployee?.id) {
        throw { code: 'EMPLOYEE_MISSING', message: 'Nie znaleziono pracownika powiązanego z zalogowanym użytkownikiem' };
      }

      const eventPayload: any = {
        name: validated.name,
        organization_id:
          validated.organization_id && validated.organization_id.trim() !== ''
            ? validated.organization_id
            : null,
        contact_person_id:
          validated.contact_person_id && validated.contact_person_id.trim() !== ''
            ? validated.contact_person_id
            : null,
        category_id:
          validated.category_id && validated.category_id.trim() !== ''
            ? validated.category_id
            : null,
        event_date: localDatetimeStringToUTC(validated.event_date),
        event_end_date: validated.event_end_date
          ? localDatetimeStringToUTC(validated.event_end_date)
          : null,
        location: validated.location,
        budget: validated.budget ?? null,
        description: eventData.description || null,
        status: validated.status,
        created_by: session.user.id,
        participants: participants.length > 0 ? participants : [],
        location_id: validated.location_id || null,
        location_room_ids: validated.location_room_ids,
        stage_room_id: validated.stage_room_id,
        my_company_id: validated.my_company_id || null,
      };

      const data = await createEventMutation(eventPayload).unwrap();

      setCreatedEventId(data.id);

      const { error: assignmentError } = await supabase.from('employee_assignments').upsert([
        {
          event_id: data.id,
          employee_id: currentEmployee.id,
          role: 'Koordynator',
          status: 'accepted',
          responded_at: new Date().toISOString(),
          can_edit_event: true,
          can_edit_agenda: true,
          can_edit_tasks: true,
          can_edit_files: true,
          can_edit_equipment: true,
          can_invite_members: true,
          can_view_budget: true,
          granted_by: session.user.id,
          permissions_updated_at: new Date().toISOString(),
        },
      ], { onConflict: 'event_id,employee_id' });

      if (assignmentError) {
        console.error('Error adding creator to team:', assignmentError);
        showSnackbar(
          'Event utworzony, ale nie udało się automatycznie dodać Cię do zespołu eventu',
          'error',
        );
      } else {
        showSnackbar('Event utworzony pomyślnie!', 'success');
      }

      setCurrentStep(2);
    } catch (err: any) {
      console.error('Error creating event:', err);
      setSaveError(eventSaveError(err));
      focusField('save-error');
    } finally {
      setLoading(false);
    }
  };

  const updateEvent = async (validated: ValidatedEventDetails) => {
    setLoading(true);
    try {
      const { error } = await supabase
        .from('events')
        .update({
          name: validated.name,
          organization_id:
            validated.organization_id && validated.organization_id.trim() !== ''
              ? validated.organization_id
              : null,
          contact_person_id:
            validated.contact_person_id && validated.contact_person_id.trim() !== ''
              ? validated.contact_person_id
              : null,
          category_id:
            validated.category_id && validated.category_id.trim() !== ''
              ? validated.category_id
              : null,
          event_date: localDatetimeStringToUTC(validated.event_date),
          event_end_date: localDatetimeStringToUTC(validated.event_end_date),
          location: validated.location,
          budget: validated.budget ?? null,
          description: eventData.description || null,
          status: validated.status,
          participants: participants.length > 0 ? participants : [],
          location_id: validated.location_id || null,
          location_room_ids: validated.location_room_ids,
          stage_room_id: validated.stage_room_id,
          my_company_id: validated.my_company_id || null,
        })
        .eq('id', createdEventId);

      if (error) throw error;

      showSnackbar('Event zaktualizowany!', 'success');
      setCurrentStep(2);
    } catch (err: any) {
      console.error('Error updating event:', err);
      setSaveError(eventSaveError(err));
      focusField('save-error');
    } finally {
      setLoading(false);
    }
  };

  const finishWizard = async () => {
    setLoading(true);
    try {
      if (!createdEventId) throw new Error('Brak ID eventu');

      // Krok 2: Utwórz ofertę jeśli wybrano
      if (createOffer && currentStep >= 2) {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        await supabase.from('offers').insert([
          {
            event_id: createdEventId,
            client_type: clientType,
            organization_id: clientType === 'business' ? eventData.organization_id || null : null,
            contact_id: clientType === 'individual' ? eventData.contact_person_id || null : null,
            contact_person_id:
              clientType === 'business' ? eventData.contact_person_id || null : null,
            offer_number: offerData.offer_number || null,
            valid_until: offerData.valid_until || null,
            notes: offerData.notes || null,
            status: 'draft',
            created_by: session?.user?.id || null,
          },
        ]);
      }

      // Krok 3: Przypisz sprzęt (używa hooka z RTK Query)
      // UWAGA: Sprzęt z oferty jest już synchronizowany przez sync_offer_equipment_to_event
      // Dodajemy tylko sprzęt dodany RĘCZNIE (bez auto_added / offer_id)
      if (assignEquipment && selectedEquipment.length > 0 && addEquipment) {
        // Filtruj - dodaj tylko sprzęt który NIE pochodzi z oferty
        const manualEquipment = selectedEquipment.filter((eq) => !eq.auto_added && !eq.offer_id);

        if (manualEquipment.length > 0) {
          // Konwertuj selectedEquipment na format oczekiwany przez addEquipment hook
          const equipmentItems = manualEquipment.map((eq) => ({
            id: eq.id,
            type: eq.type || (eq.kit_id ? 'kit' : 'item'),
            quantity: eq.quantity,
            notes: eq.notes || undefined,
          }));

          await addEquipment(equipmentItems);
        }
      }

      // Krok 4: Przypisz / zaproś zespół (TAK JAK MODAL)
      if (assignTeam && selectedEmployees.length > 0) {
        for (const emp of selectedEmployees) {
          await addEmployee({
            employeeId: emp.id,
            role: emp.role || '',
            responsibilities: emp.responsibilities || '',
            access_level_id: emp.access_level_id || null,
            permissions: emp.permissions || {
              can_edit_event: false,
              can_edit_agenda: false,
              can_edit_tasks: false,
              can_edit_files: false,
              can_edit_equipment: false,
              can_invite_members: false,
              can_view_budget: false,
            },
          });
        }
      }

      // Krok 5: Przypisz pojazdy
      if (assignVehicles && selectedVehicles.length > 0) {
        const vehicleItems = selectedVehicles.map((veh) => ({
          event_id: createdEventId,
          vehicle_id: veh.id,
          assigned_at: new Date().toISOString(),
        }));
        await supabase.from('event_vehicles').insert(vehicleItems);

        // Invaliduj cache RTK Query aby automatycznie odświeżyć dane
        dispatch(eventsApi.util.invalidateTags([{ type: 'EventVehicles', id: createdEventId }]));
      }

      // Krok 6: Przypisz podwykonawców
      if (assignSubcontractors && selectedSubcontractors.length > 0) {
        const subcontractorItems = selectedSubcontractors.map((sub) => ({
          event_id: createdEventId,
          subcontractor_id: sub.id,
          description: sub.description || '',
        }));
        await supabase.from('event_subcontractors').insert(subcontractorItems);

        // Invaliduj cache RTK Query aby automatycznie odświeżyć dane
        dispatch(
          eventsApi.util.invalidateTags([{ type: 'EventSubcontractors', id: createdEventId }]),
        );
      }

      showSnackbar('Event utworzony pomyślnie ze wszystkimi szczegółami!', 'success');
      onSuccess();
      onClose();
      resetWizard();
    } catch (err: any) {
      console.error('Error finishing wizard:', err);
      showSnackbar('Błąd: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const resetWizard = () => {
    autoLocation.current = null;
    setValidationSubmitted(false);
    setContactSubmitted(false);
    setSaveError(null);
    setCurrentStep(1);
    setCreatedEventId(null);
    setClientType('business');
    setEventData({
      name: '',
      organization_id: '',
      contact_person_id: '',
      category_id: '',
      event_date: '',
      event_end_date: '',
      location: '',
      budget: '',
      description: '',
      status: 'offer_sent',
      location_id: null,
      location_room_ids: [] as string[],
      stage_room_id: null as string | null,
      my_company_id: '',
    });
    setShowNewContactForm(false);
    setNewContact({ first_name: '', last_name: '', email: '', phone: '' });
    setParticipants([]);
    setRelatedEventIds([]);
    setCreateOffer(false);
    setAssignEquipment(false);
    setAssignTeam(false);
    setAssignVehicles(false);
    setAssignSubcontractors(false);
    setSelectedEquipment([]);
    setSelectedEmployees([]);
    setSelectedVehicles([]);
    setSelectedSubcontractors([]);
  };

  if (!isOpen) return null;

  const currentStepInfo = steps[currentStep - 1];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl border border-[#d3bb73]/20 bg-[#0f1117]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#d3bb73]/10 p-6">
          <div className="flex items-center gap-3">
            <currentStepInfo.icon className="h-6 w-6 text-[#d3bb73]" />
            <div>
              <h2 className="text-xl font-light text-[#e5e4e2]">Nowy event</h2>
              <p className="text-sm text-[#e5e4e2]/60">
                Krok {currentStep} z {steps.length}: {currentStepInfo.name}
              </p>
            </div>
          </div>
          <button
            disabled={loading || contactSaving}
            onClick={() => {
              onClose();
              resetWizard();
            }}
            className="rounded-lg p-2 transition-colors hover:bg-[#d3bb73]/10"
          >
            <X className="h-5 w-5 text-[#e5e4e2]" />
          </button>
        </div>

        {/* Progress indicator */}
        <div className="border-b border-[#d3bb73]/10 px-6 py-4">
          <div className="flex items-center justify-between">
            {steps.map((step, index) => (
              <div key={step.id} className="flex flex-1 items-center">
                <div className="flex flex-1 flex-col items-center">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-full border-2 transition-colors ${
                      step.id < currentStep
                        ? 'border-[#d3bb73] bg-[#d3bb73] text-[#1c1f33]'
                        : step.id === currentStep
                          ? 'border-[#d3bb73] bg-[#d3bb73]/20 text-[#d3bb73]'
                          : 'border-[#d3bb73]/30 bg-[#1c1f33] text-[#e5e4e2]/50'
                    }`}
                  >
                    {step.id < currentStep ? (
                      <Check className="h-5 w-5" />
                    ) : (
                      <step.icon className="h-5 w-5" />
                    )}
                  </div>
                  <span
                    className={`mt-2 text-xs ${
                      step.id === currentStep ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/50'
                    }`}
                  >
                    {step.name}
                  </span>
                  {!step.required && <span className="text-[10px] text-[#e5e4e2]/40">(opcja)</span>}
                </div>
                {index < steps.length - 1 && (
                  <div
                    className={`mx-2 h-0.5 flex-1 ${
                      step.id < currentStep ? 'bg-[#d3bb73]' : 'bg-[#d3bb73]/20'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Content - będzie w następnej części */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* Step 1: Szczegóły eventu */}
          {currentStep === 1 && (
            <fieldset ref={detailsRef} disabled={loading || contactSaving} aria-busy={loading || contactSaving} className="mx-auto min-w-0 max-w-2xl space-y-4">
              {Object.keys(fieldErrors).length > 0 && (
                <div role="alert" className="rounded-lg bg-red-500/10 p-4 text-sm text-red-200">
                  <p className="font-medium">Popraw poniższe pola przed zapisem eventu:</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {Object.entries(fieldErrors).map(([field, message]) => (
                      <li key={field}><button type="button" onClick={() => focusField(field)} className="text-left underline underline-offset-2">{message}</button></li>
                    ))}
                  </ul>
                </div>
              )}
              {saveError && (
                <div data-event-field="save-error" tabIndex={-1} role="alert" className="rounded-lg bg-red-500/10 p-4 text-sm text-red-200">
                  <p>{saveError.message}</p>
                  {saveError.details && <details className="mt-2">
                    <summary className="cursor-pointer">Szczegóły dla administratora</summary>
                    <pre className="mt-2 select-text whitespace-pre-wrap break-words font-sans text-xs">{saveError.details}</pre>
                  </details>}
                </div>
              )}
              <div className="mb-6 rounded-lg border border-blue-500/20 bg-blue-500/10 p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-blue-400" />
                  <div className="text-sm text-blue-300">
                    <p className="mb-1 font-medium">Podstawowe informacje o evencie</p>
                    <p className="text-blue-300/80">
                      Wypełnij wymagane pola. Po utworzeniu eventu będziesz mógł dodać szczegóły
                      takie jak oferta, sprzęt, zespół i logistyka.
                    </p>
                  </div>
                </div>
              </div>
              <div role="group" tabIndex={-1} {...inputProps('my_company_id', 'Firma realizująca')}>
                <CompanySelector
                  value={eventData.my_company_id}
                  onChange={(myCompanyId) =>
                    setEventData((prev) => ({ ...prev, my_company_id: myCompanyId as string }))
                  }
                  showAllOption={false}
                  label="Firma realizująca"
                  className="w-full"
                />
                {fieldError('my_company_id')}
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                  Nazwa eventu *
                </label>
                <input
                  type="text"
                  {...inputProps('name', 'Nazwa eventu')}
                  value={eventData.name}
                  onChange={(e) => setEventData({ ...eventData, name: e.target.value })}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                  placeholder="np. Konferencja Tech Summit 2025"
                />
                {fieldError('name')}
              </div>

              {/* Typ klienta */}
              <div role="group" tabIndex={-1} {...inputProps('clientType', 'Typ klienta')}>
                <label className="mb-3 block text-sm font-medium text-[#e5e4e2]">
                  Typ klienta *
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setClientType('business');
                      setEventData((prev) => withVenue(organizations, { ...prev, organization_id: '', contact_person_id: '' }, ''));
                    }}
                    className={`rounded-lg border-2 p-4 text-left transition-all ${
                      clientType === 'business'
                        ? 'border-[#d3bb73] bg-[#d3bb73]/10'
                        : 'border-[#d3bb73]/20 hover:border-[#d3bb73]/40'
                    }`}
                  >
                    <Building2
                      className={`mb-2 h-5 w-5 ${clientType === 'business' ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/50'}`}
                    />
                    <div className="font-medium text-[#e5e4e2]">Businessowy</div>
                    <div className="mt-1 text-xs text-[#e5e4e2]/60">
                      Firmy, agencje, organizacje
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setClientType('individual');
                      setEventData((prev) => withVenue(organizations, { ...prev, organization_id: '', contact_person_id: '' }, ''));
                    }}
                    className={`rounded-lg border-2 p-4 text-left transition-all ${
                      clientType === 'individual'
                        ? 'border-[#d3bb73] bg-[#d3bb73]/10'
                        : 'border-[#d3bb73]/20 hover:border-[#d3bb73]/40'
                    }`}
                  >
                    <User
                      className={`mb-2 h-5 w-5 ${clientType === 'individual' ? 'text-[#d3bb73]' : 'text-[#e5e4e2]/50'}`}
                    />
                    <div className="font-medium text-[#e5e4e2]">Indywidualny</div>
                    <div className="mt-1 text-xs text-[#e5e4e2]/60">Prywatny, wesela</div>
                  </button>
                </div>
              </div>

              {fieldError('clientType')}

              {/* Klient businessowy */}
              {clientType === 'business' && (
                <>
                  <div role="group" tabIndex={-1} {...inputProps('organization_id', 'Organizacja')}>
                    <OrganizationSearchSelect
                      organizations={organizations}
                      value={eventData.organization_id}
                      onChange={(orgId) => {
                        setEventData((prev) => withVenue(organizations, { ...prev, organization_id: orgId, contact_person_id: '' }, orgId));
                      }}
                    />
                    {fieldError('organization_id')}
                  </div>

                  {eventData.organization_id && (
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <label className="block text-sm font-medium text-[#e5e4e2]">
                          Osoba kontaktowa
                        </label>
                        <button
                          type="button"
                          onClick={() => { setContactSubmitted(false); setShowNewContactForm(true); }}
                          className="flex items-center gap-1 text-xs text-[#d3bb73] hover:text-[#d3bb73]/80"
                        >
                          <Plus className="h-3 w-3" />
                          Dodaj nową
                        </button>
                      </div>
                      <select
                        {...inputProps('contact_person_id', 'Osoba kontaktowa')}
                        value={eventData.contact_person_id}
                        onChange={(e) =>
                          setEventData({ ...eventData, contact_person_id: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                      >
                        <option value="">Wybierz kontakt</option>
                        {filteredContacts.map((contact) => (
                          <option key={contact.id} value={contact.id}>
                            {contact.full_name}
                          </option>
                        ))}
                      </select>
                      {fieldError('contact_person_id')}
                      {filteredContacts.length === 1 && eventData.contact_person_id && (
                        <p className="mt-1 text-xs text-green-400">
                          ✓ Automatycznie wybrano jedyną osobę kontaktową
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Klient indywidualny */}
              {clientType === 'individual' && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="block text-sm font-medium text-[#e5e4e2]">
                      Osoba kontaktowa
                    </label>
                    <button
                      type="button"
                      onClick={() => { setContactSubmitted(false); setShowNewContactForm(true); }}
                      className="flex items-center gap-1 text-xs text-[#d3bb73] hover:text-[#d3bb73]/80"
                    >
                      <Plus className="h-3 w-3" />
                      Dodaj nową
                    </button>
                  </div>
                  <div role="group" tabIndex={-1} {...inputProps('contact_person_id', 'Osoba kontaktowa')}>
                    <SearchSelect
                      items={filteredContacts}
                      value={eventData.contact_person_id}
                      onChange={(id) => setEventData({ ...eventData, contact_person_id: id })}
                      placeholder="Wybierz lub dodaj nową osobę"
                      emptyText="Brak pasujących kontaktów"
                      getLabel={(c) => c.full_name}
                      // jeśli chcesz szukać też po emailu/telefonie, dodaj:
                      // getSearchText={(c) => `${c.full_name} ${c.email ?? ''} ${c.phone ?? ''}`}
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                      dropdownClassName="absolute z-50 mt-2 max-h-72 w-full overflow-auto rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] shadow-lg"
                    />
                    {fieldError('contact_person_id')}
                  </div>
                </div>
              )}

              {/* Formularz nowej osoby kontaktowej */}
              {showNewContactForm && (
                <div className="space-y-3 rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <h4 className="text-sm font-medium text-[#e5e4e2]">Nowa osoba kontaktowa</h4>
                    <button
                      type="button"
                      onClick={() => setShowNewContactForm(false)}
                      className="text-[#e5e4e2]/50 hover:text-[#e5e4e2]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <input
                        type="text"
                        placeholder="Imię *"
                        {...contactInputProps('first_name', 'Imię')}
                        value={newContact.first_name}
                        onChange={(e) => setNewContact({ ...newContact, first_name: e.target.value })}
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1117] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                      />
                      {contactError('first_name')}
                    </div>
                    <div>
                      <input
                        type="text"
                        placeholder="Nazwisko *"
                        {...contactInputProps('last_name', 'Nazwisko')}
                        value={newContact.last_name}
                        onChange={(e) => setNewContact({ ...newContact, last_name: e.target.value })}
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1117] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                      />
                      {contactError('last_name')}
                    </div>
                  </div>
                  <div>
                    <input
                      type="email"
                      placeholder="Email"
                      {...contactInputProps('email', 'E-mail')}
                      value={newContact.email}
                      onChange={(e) => setNewContact({ ...newContact, email: e.target.value })}
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1117] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                    />
                    {contactError('email')}
                  </div>
                  <div>
                    <input
                      type="tel"
                      placeholder="Telefon"
                      {...contactInputProps('phone', 'Telefon')}
                      value={newContact.phone}
                      onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })}
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1117] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                    />
                    {contactError('phone')}
                  </div>
                  <button
                    type="button"
                    onClick={handleCreateContact}
                    disabled={contactSaving || loading}
                    className="w-full rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90"
                  >
                    {contactSaving ? 'Zapisywanie osoby…' : 'Dodaj osobę kontaktową'}
                  </button>
                </div>
              )}

              <div>
                <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">Kategoria</label>
                <select
                  {...inputProps('category_id', 'Kategoria')}
                  value={eventData.category_id}
                  onChange={(e) => {
                    // Kategoria z marką (Wesele → Event Rulers) ustawia firmę realizującą (baza i tak ją zapisze).
                    const categoryId = e.target.value;
                    const rule = categoryCompanyRule(categories, categoryId);
                    setEventData({ ...eventData, category_id: categoryId, ...(rule ? { my_company_id: rule.companyId } : {}) });
                  }}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                >
                  <option value="">Wybierz kategorię</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
                {fieldError('category_id')}
                {(() => {
                  const rule = categoryCompanyRule(categories, eventData.category_id);
                  return rule ? <p className="mt-1.5 text-xs text-[#d3bb73]/80">{categoryCompanyHint(rule, categoryCompanyNames[rule.companyId])}</p> : null;
                })()}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                    Data rozpoczęcia *
                  </label>
                  <input
                    type="datetime-local"
                    {...inputProps('event_date', 'Data rozpoczęcia')}
                    value={eventData.event_date}
                    onChange={(e) => setEventData({ ...eventData, event_date: e.target.value })}
                    className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                  />
                  {fieldError('event_date')}
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                    Data zakończenia
                  </label>
                  <input
                    type="datetime-local"
                    min={eventData.event_date}
                    {...inputProps('event_end_date', 'Data zakończenia')}
                    value={eventData.event_end_date}
                    onChange={(e) => setEventData({ ...eventData, event_end_date: e.target.value })}
                    className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                  />
                  {fieldError('event_end_date')}
                </div>
              </div>
              <SpecialDayNotice from={eventData.event_date || null} to={eventData.event_end_date || null} />

              <div>
                <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                  Lokalizacja *
                </label>
                <div role="group" tabIndex={-1} {...inputProps('location', 'Lokalizacja')}>
                  <LocationSelector
                    value={eventData.location}
                    onChange={(value, locationData) => {
                      const locId = (locationData as any)?.id ?? (locationData as any)?._id ?? null;

                      setEventData((prev) => ({
                        ...prev,
                        location: value,
                        location_id: locId,
                        location_room_ids: prev.location_id === locId ? prev.location_room_ids : [],
                        stage_room_id: prev.location_id === locId ? prev.stage_room_id : null,
                      }));
                    }}
                    placeholder="Wybierz z listy lub wyszukaj nową lokalizację..."
                  />
                  {fieldError('location')}
                  <div data-event-field="location_id" tabIndex={-1}>{fieldError('location_id')}</div>
                </div>
                <div role="group" tabIndex={-1} {...inputProps('location_room_ids', 'Sale realizacji')}>
                  <EventRoomSelector
                    locationId={eventData.location_id || null}
                    selected={eventData.location_room_ids}
                    stage={eventData.stage_room_id}
                    onChange={(ids, stage) =>
                      setEventData((prev) => ({
                        ...prev,
                        location_room_ids: ids,
                        stage_room_id: stage,
                      }))
                    }
                  />
                  {fieldError('location_room_ids')}
                  <div data-event-field="stage_room_id" tabIndex={-1}>{fieldError('stage_room_id')}</div>
                </div>
                <p className="mt-1 text-xs text-[#e5e4e2]/50">
                  Wybierz z zapisanych lokalizacji lub wyszukaj nową w Google Maps
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                    Budżet (PLN)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    {...inputProps('budget', 'Budżet (PLN)')}
                    value={eventData.budget}
                    onChange={(e) => setEventData({ ...eventData, budget: e.target.value })}
                    className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                    placeholder="0"
                  />
                  {fieldError('budget')}
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">Status</label>
                  <select
                    {...inputProps('status', 'Status')}
                    value={eventData.status}
                    onChange={(e) => setEventData({ ...eventData, status: e.target.value })}
                    className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                  >
                    {Object.entries(eventStatusLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {fieldError('status')}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">Opis</label>
                <textarea
                  value={eventData.description}
                  onChange={(e) => setEventData({ ...eventData, description: e.target.value })}
                  rows={4}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                  placeholder="Dodatkowe informacje o evencie..."
                />
              </div>
            </fieldset>
          )}

          {/* Step 2: Oferta */}
          {currentStep === 2 && (
            <div className="mx-auto max-w-2xl space-y-6">
              <div className="rounded-lg border border-blue-500/20 bg-blue-500/10 p-4">
                <label className="flex cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={createOffer}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setCreateOffer(checked);
                      if (checked && createdEventId) {
                        // Otwórz OfferWizard
                        setShowOfferWizard(true);
                      }
                    }}
                    className="h-5 w-5 rounded border-[#d3bb73]/30 text-[#d3bb73] focus:ring-[#d3bb73]"
                  />
                  <span className="text-sm text-blue-300">
                    Utwórz ofertę dla tego eventu (otwiera kreator oferty)
                  </span>
                </label>
              </div>

              {createOffer && !createdEventId && (
                <div className="rounded-lg border border-yellow-500/20 bg-yellow-500/10 p-4">
                  <p className="text-sm text-yellow-300">
                    Najpierw utwórz event w kroku 1, aby móc dodać ofertę.
                  </p>
                </div>
              )}

              {createOffer && createdEventId ? (
                <div className="space-y-4">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                      Numer oferty
                    </label>
                    <input
                      type="text"
                      value={offerData.offer_number}
                      onChange={(e) => setOfferData({ ...offerData, offer_number: e.target.value })}
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                      placeholder="Zostaw puste aby wygenerować automatycznie"
                    />
                    <p className="mt-1 text-xs text-[#e5e4e2]/50">
                      Pozostaw puste - numer zostanie wygenerowany automatycznie (OF/YYYY/MM/XXX)
                    </p>
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                      Ważna do
                    </label>
                    <input
                      type="date"
                      value={offerData.valid_until}
                      onChange={(e) => setOfferData({ ...offerData, valid_until: e.target.value })}
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">Notatki</label>
                    <textarea
                      value={offerData.notes}
                      onChange={(e) => setOfferData({ ...offerData, notes: e.target.value })}
                      rows={4}
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none"
                      placeholder="Dodatkowe informacje do oferty..."
                    />
                  </div>

                  <div className="rounded-lg border border-yellow-500/20 bg-yellow-500/10 p-4">
                    <p className="text-sm text-yellow-300">
                      Oferta zostanie utworzona jako szkic. Możesz dodać pozycje i szczegóły później
                      w zakładce Oferty eventu.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center text-[#e5e4e2]/50">
                  <p>Ofertę możesz utworzyć później ze strony szczegółów eventu</p>
                </div>
              )}
            </div>
          )}

          {/* Step 3: Sprzęt */}
          {currentStep === 3 && (
            <EquipmentStep
              assignEquipment={assignEquipment}
              setAssignEquipment={setAssignEquipment}
              selectedEquipment={selectedEquipment}
              setSelectedEquipment={setSelectedEquipment}
              equipmentList={equipmentList}
            />
          )}

          {/* Step 4: Zespół */}
          {/* {currentStep === 4 && (
            <div>
              <TeamStep
                assignTeam={assignTeam}
                setAssignTeam={setAssignTeam}
                selectedEmployees={selectedEmployees}
                setSelectedEmployees={setSelectedEmployees}
                employeesList={employeesList}
                eventId={createdEventId}
              />
            </div>
          )} */}

          {/* Steps 5-6 - proste wersje */}
          {/* {currentStep > 4 && (
            <div className="py-12 text-center text-[#e5e4e2]/50">
              <p className="mb-4">
                Krok {currentStep}: {currentStepInfo.name}
              </p>
              <p className="text-sm">Te szczegóły możesz dodać później ze strony eventu</p>
            </div>
          )} */}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#d3bb73]/10 p-6">
          <button
            onClick={handleBack}
            disabled={currentStep === 1 || loading || contactSaving}
            className="flex items-center gap-2 rounded-lg px-4 py-2 text-[#e5e4e2] transition-colors hover:bg-[#d3bb73]/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ChevronLeft className="h-4 w-4" />
            Wstecz
          </button>

          <div className="flex items-center gap-3">
            {currentStep > 1 && (
              <button
                onClick={handleSkip}
                disabled={loading}
                className="rounded-lg px-4 py-2 text-[#e5e4e2]/70 transition-colors hover:bg-[#d3bb73]/10"
              >
                Pomiń
              </button>
            )}

            <button
              onClick={handleNext}
              disabled={loading || contactSaving}
              className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-6 py-2 font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? (
                'Przetwarzanie...'
              ) : currentStep === 1 ? (
                createdEventId ? (
                  <>
                    Zapisz zmiany
                    <ChevronRight className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    Utwórz event
                    <ChevronRight className="h-4 w-4" />
                  </>
                )
              ) : currentStep === steps.length ? (
                <>
                  <Check className="h-4 w-4" />
                  Zakończ
                </>
              ) : (
                <>
                  Dalej
                  <ChevronRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* OfferWizard - otwiera się gdy user zaznaczy checkbox */}
      {showOfferWizard && createdEventId && (
        <OfferWizard
          isOpen={showOfferWizard}
          onClose={() => {
            setShowOfferWizard(false);
            setCreateOffer(false);
          }}
          eventId={createdEventId}
          organizationId={eventData.organization_id}
          contactId={eventData.contact_person_id}
          clientType={clientType}
          onSuccess={async () => {
            setShowOfferWizard(false);
            // Oferta jest już zapisana przez kreator oferty — „Zakończ” nie może dodać drugiej, pustej oferty.
            setCreateOffer(false);
            showSnackbar('Oferta utworzona pomyślnie!', 'success');
            // Automatycznie przejdź do kroku 3 (Sprzęt)
            setCurrentStep(3);
            // Załaduj sprzęt z oferty
            await loadEquipmentFromOffer();
            // Załaduj listę dostępnego sprzętu
            if (!equipmentList.length) await fetchEquipment();
          }}
        />
      )}
    </div>
  );
}
