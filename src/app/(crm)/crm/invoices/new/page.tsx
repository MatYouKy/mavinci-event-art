'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/browser';
import { financeEntities } from '@/lib/invoices/financeEntities';
import { ArrowLeft, CalendarDays, Link2, Plus, Trash2, Save } from 'lucide-react';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import { useInvoiceFinanceAccess } from '@/hooks/useInvoiceFinanceAccess';
import { canIssueInvoiceInCompany, issuesOnlyOwnEventInvoices } from '@/lib/invoices/financeAccess';
import BuyerSearchInput from './components/BuyerSearchInput';
import AddBuyerModal from './components/AddBuyerModal';
import InvoiceNumberInput from './components/InvoiceNumberInput';
import InvoiceBillingContext, {
  type BillingArrangement,
} from './components/InvoiceBillingContext';
import InvoiceRecipientEditor from '@/components/crm/invoices/InvoiceRecipientEditor';
import InvoicePartyCorrectionComparison from '@/components/crm/invoices/InvoicePartyCorrectionComparison';
import InvoiceBuyerCorrectionEditor, { buyerCorrectionDraftFromInvoice, normalizeCorrectionNip, type InvoiceBuyerCorrectionDraft } from './components/InvoiceBuyerCorrectionEditor';
import { createEmptyInvoiceRecipientDraft, invoiceRecipientPayload, recipientDraftFromInvoice, validateInvoiceRecipientDraft, type InvoiceRecipientDraft } from '@/lib/invoices/ksefRecipient';
import { MyCompany } from '../../settings/my-companies/page';
import { loadInvoiceItemSourceChoices, type InvoiceItemSourceChoice } from '@/lib/invoices/invoiceItemSourceChoices';
import { getNextAdvanceContext, type NextAdvanceContext } from '@/lib/invoices/nextAdvancePrefill';
import { DEFAULT_INVOICE_PAYMENT_TERM_DAYS, getInvoicePaymentDueDate } from '@/lib/invoices/paymentTerm';
import { getCurrentInvoiceIssuer } from '@/lib/invoices/currentInvoiceIssuer';
import { fetchInvoiceBuyerLink, type InvoiceBuyerLink } from '@/lib/organizations/invoiceBuyer';
import {
  RENTAL_INVOICE_KIND_LABELS,
  isRentalId,
  isRentalInvoiceKind,
  linkIssuedRentalInvoice,
  listRentalInvoiceOptions,
  loadRentalInvoicePrefill,
  rentalDate,
  rentalErrorMessage,
  type RentalInvoice,
  type RentalInvoiceOption,
  type RentalInvoicePrefill,
} from '@/lib/CRM/rental/rental';

interface EventOption {
  id: string;
  name: string;
  event_date: string | null;
  my_company_id: string | null;
  organization_id: string | null;
  contact_person_id: string | null;
  billing_arrangement?: BillingArrangement | null;
  billing_organization_id?: string | null;
}

interface SettlementGroupContext {
  id: string;
  name: string;
  primary_event_id: string;
  events: Array<Pick<EventOption, 'id' | 'name' | 'event_date'>>;
}

interface IndividualContact {
  id: string;
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
}

interface Organization {
  id: string;
  name: string;
  alias?: string | null;
  nip: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  client_type?: string;
  country?: string | null;
  email: string;
  phone: string;
  bank_name: string;
  bank_account: string;
}

interface InvoiceItem {
  position_number: number;
  name: string;
  unit: string;
  quantity: number;
  price_net: number;
  vat_rate: number;
  vat_code: '23' | '8' | '5' | '0' | '0 KR' | '0 WDT' | '0 EX' | 'zw' | 'np' | 'np I' | 'np II' | 'oo';
  vat_exemption_reason?: string;

  before_quantity?: number;
  before_price_net?: number;
  before_value_net?: number;
  before_vat_amount?: number;
  before_value_gross?: number;

  after_quantity?: number;
  after_price_net?: number;
  after_value_net?: number;
  after_vat_amount?: number;
  after_value_gross?: number;
}

const round2 = (value: number) => Number(value.toFixed(2));

const netFromGross = (gross: number, vatRate: number) => {
  return round2(gross / (1 + vatRate / 100));
};

const grossFromNet = (net: number, vatRate: number) => {
  return round2(net * (1 + vatRate / 100));
};

/** Kolumny listy pozycji faktury: numer, nazwa, j.m., ilość, cena netto, cena brutto, VAT, wartość brutto, usuń (jak na Macu). */
const INVOICE_ITEM_GRID = 'grid grid-cols-[2rem_minmax(11rem,1fr)_5.5rem_5rem_7rem_7rem_10rem_7.5rem_2rem] gap-2';

/** „1 pozycja”, „3 pozycje”, „5 pozycji”. */
const invoiceItemsLabel = (count: number) => {
  const tens = count % 100, units = count % 10;
  const word = count === 1 ? 'pozycja' : units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? 'pozycje' : 'pozycji';
  return `${count} ${word}`;
};

export default function NewInvoicePage() {
  const router = useRouter();
  const {
    isAdmin,
    loading: employeeLoading,
  } = useCurrentEmployee();
  const { access: financeAccess, loading: financeAccessLoading, error: financeAccessError } = useInvoiceFinanceAccess();
  // Zakres „Faktury za własne eventy”: faktura zawsze powiązana z eventem z własnej sprzedaży (bez wypożyczeń).
  const ownEventOnly = issuesOnlyOwnEventInvoices(financeAccess);
  const canUseInvoiceEvent = (id: string) => !id || Boolean(financeAccess && (
    financeAccess.scope === 'company' || financeAccess.soldEventIds.includes(id)
  ));
  const searchParams = useSearchParams();
  const { showSnackbar } = useSnackbar();
  const eventId = searchParams.get('event');
  const urlType = searchParams.get('type');
  const urlRelated = searchParams.get('related');
  const advanceFrom = urlType === 'advance' ? searchParams.get('advanceFrom') : null;
  const [nextAdvanceContext, setNextAdvanceContext] = useState<NextAdvanceContext | null>(null);
  const [advancePrefillLoading, setAdvancePrefillLoading] = useState(Boolean(advanceFrom));
  const [advancePrefillError, setAdvancePrefillError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationsLoading, setOrganizationsLoading] = useState(true);
  const [organizationsError, setOrganizationsError] = useState<string | null>(null);
  const organizationsRequest = useRef(0);
  const [myCompanies, setMyCompanies] = useState<MyCompany[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [eventCompanyLoading, setEventCompanyLoading] = useState(Boolean(eventId && !advanceFrom && urlType !== 'corrective'));
  const [eventCompanyMessage, setEventCompanyMessage] = useState<string | null>(null);
  const eventCompanyRequest = useRef(0);
  const companyPrefilledForEvent = useRef<string | null>(null);
  const [settings, setSettings] = useState<any>(null);
  const [showAddBuyerModal, setShowAddBuyerModal] = useState(false);
  const [includeDefaultFooterNote, setIncludeDefaultFooterNote] = useState(true);
  const [invoiceNote, setInvoiceNote] = useState('');

  const [invoiceType, setInvoiceType] = useState<'vat' | 'proforma' | 'advance' | 'corrective'>(
    urlType === 'corrective' ? 'corrective' : urlType === 'advance' ? 'advance' : 'vat',
  );
  const [invoiceNumber, setInvoiceNumber] = useState<string>('');
  const [invoiceNumberIsAuto, setInvoiceNumberIsAuto] = useState(true);
  const [issueDate, setIssueDate] = useState(new Date().toISOString().split('T')[0]);
  const [saleDate, setSaleDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentDays, setPaymentDays] = useState(String(DEFAULT_INVOICE_PAYMENT_TERM_DAYS));
  const [paymentMethod, setPaymentMethod] = useState<'Przelew' | 'Gotówka' | 'Karta' | 'BLIK'>(
    'Przelew',
  );
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [items, setItems] = useState<InvoiceItem[]>([
    {
      position_number: 1,
      name: '',
      unit: 'szt.',
      quantity: 1,
      price_net: 0,
      vat_rate: 23,
      vat_code: '23',
      before_value_net: 0,
      before_vat_amount: 0,
    },
  ]);
  const [simplifiedInvoice, setSimplifiedInvoice] = useState(false);
  const [acceptedPricing, setAcceptedPricing] = useState<{ label: string; net: number; gross: number; discount: number; notice: string } | null>(null);
  const [pricingPrefillError, setPricingPrefillError] = useState<string | null>(null);
  const [simplifiedServiceName, setSimplifiedServiceName] = useState('Obsługa muzyczna');
  const [itemSources, setItemSources] = useState<InvoiceItemSourceChoice[]>([]);
  const [selectedItemSource, setSelectedItemSource] = useState<'calculation' | 'offer' | 'manual'>('manual');
  const [preferredItemSource, setPreferredItemSource] = useState<'calculation' | 'offer' | null>(null);
  const [itemSourcesLoading, setItemSourcesLoading] = useState(false);
  const itemEditRevision = useRef(0);

  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionType, setCorrectionType] = useState<1 | 2 | 3>(2);
  const [correctionScope, setCorrectionScope] = useState<'full' | 'partial'>('full');
  const [correctionKind, setCorrectionKind] = useState<'amount' | 'party_data'>('amount');
  const [correctedBuyer, setCorrectedBuyer] = useState<InvoiceBuyerCorrectionDraft>(() => buyerCorrectionDraftFromInvoice({}));
  const [originalRecipientDraft, setOriginalRecipientDraft] = useState<InvoiceRecipientDraft | null>(null);
  const [partyDataConfirmed, setPartyDataConfirmed] = useState(false);
  const [relatedInvoiceId, setRelatedInvoiceId] = useState('');
  const [correctedInvoiceNumber, setCorrectedInvoiceNumber] = useState('');
  const [correctedInvoiceIssueDate, setCorrectedInvoiceIssueDate] = useState('');
  const [correctedInvoiceKsefNumber, setCorrectedInvoiceKsefNumber] = useState('');
  const [correctedInvoiceWasInKsef, setCorrectedInvoiceWasInKsef] = useState(false);
  const [availableInvoices, setAvailableInvoices] = useState<any[]>([]);
  const [buyerIsPrivatePerson, setBuyerIsPrivatePerson] = useState(false);

  const [urlRelatedLoaded, setUrlRelatedLoaded] = useState(false);
  const [individualSearch, setIndividualSearch] = useState('');

  const [individualContacts, setIndividualContacts] = useState<IndividualContact[]>([]);
  const [selectedIndividualId, setSelectedIndividualId] = useState('');

  const [selectedEventId, setSelectedEventId] = useState<string>(eventId || '');
  // „Powiąż fakturę z”: event albo wypożyczenie. Rental → Rozliczenie → „Wystaw fakturę” otwiera formularz z `?rental=…&rentalKind=…`
  // (klient, działalność, data sprzedaży i pozycje z wypożyczenia; po wystawieniu faktura dołącza się do wypożyczenia).
  const rentalParam = searchParams.get('rental');
  const rentalKindParam = searchParams.get('rentalKind');
  const urlRentalId = !eventId && !advanceFrom && urlType !== 'corrective' && isRentalId(rentalParam) ? rentalParam : null;
  const urlRentalKind: RentalInvoice['kind'] = isRentalInvoiceKind(rentalKindParam) ? rentalKindParam : 'rental';
  const [linkTarget, setLinkTarget] = useState<'event' | 'rental'>(urlRentalId ? 'rental' : 'event');
  const [selectedRentalId, setSelectedRentalId] = useState(urlRentalId || '');
  const [rentalKind, setRentalKind] = useState<RentalInvoice['kind']>(urlRentalKind);
  const [rentalOptions, setRentalOptions] = useState<RentalInvoiceOption[]>([]);
  const [rentalOptionsError, setRentalOptionsError] = useState<string | null>(null);
  const [rentalPrefill, setRentalPrefill] = useState<RentalInvoicePrefill | null>(null);
  const [rentalLoading, setRentalLoading] = useState(Boolean(urlRentalId));
  const [rentalError, setRentalError] = useState<string | null>(null);
  const rentalRequest = useRef(0);
  const urlRentalApplied = useRef(false);
  const [organizationEvents, setOrganizationEvents] = useState<EventOption[]>([]);
  const [linkedEvent, setLinkedEvent] = useState<EventOption | null>(null);
  const [settlementGroup, setSettlementGroup] = useState<SettlementGroupContext | null>(null);
  const [billingArrangement, setBillingArrangement] =
    useState<BillingArrangement>('direct');
  const [serviceRecipientOrganizationId, setServiceRecipientOrganizationId] =
    useState<string>('');
  const [serviceRecipientContactId, setServiceRecipientContactId] = useState<string>('');
  const [recipientDraft, setRecipientDraft] = useState<InvoiceRecipientDraft>(createEmptyInvoiceRecipientDraft);
  const [recipientPrefillError, setRecipientPrefillError] = useState<string | null>(null);
  // Klient wydarzenia rozliczany na inną organizację (np. szkoła → gmina) — z karty organizacji.
  const [eventBuyerLink, setEventBuyerLink] = useState<{ eventId: string; link: InvoiceBuyerLink | null } | null>(null);
  // Ta sama informacja dla nabywcy wybranego ręcznie: podpowiedź „wystaw na gminę”.
  const [selectedBuyerLink, setSelectedBuyerLink] = useState<InvoiceBuyerLink | null>(null);
  const [buyerOverrideConfirmed, setBuyerOverrideConfirmed] = useState(false);
  const [originalInvoice, setOriginalInvoice] = useState<Record<string, any> | null>(null);
  const [originalInvoiceLoading, setOriginalInvoiceLoading] = useState(false);
  const partyEditRevision = useRef(0);
  const partiesPrefilledForEvent = useRef<string | null>(null);

  const [isPaid, setIsPaid] = useState(false);
  const [paidDate, setPaidDate] = useState(new Date().toISOString().split('T')[0]);
  const [advancePercent, setAdvancePercent] = useState(30);
  const [proformaPercent, setProformaPercent] = useState(100);

  const [privateBuyer, setPrivateBuyer] = useState({
    firstName: '',
    lastName: '',
    street: '',
    postalCode: '',
    city: '',
    email: '',
    phone: '',
  });

  const isPartyDataCorrection = invoiceType === 'corrective' && correctionKind === 'party_data';
  const rentalLinkActive = linkTarget === 'rental' && Boolean(selectedRentalId) && !eventId && !advanceFrom && invoiceType !== 'corrective';
  const currencyCode = nextAdvanceContext?.source.currency_code || (invoiceType === 'corrective' ? originalInvoice?.currency_code : null) || 'PLN';
  const currencyLabel = currencyCode === 'PLN' ? 'zł' : currencyCode;
  const sourceBuyer = invoiceType === 'corrective' ? originalInvoice : nextAdvanceContext?.source;
  const selectedBuyerOrganization: Organization | undefined = isPartyDataCorrection ? {
    id: correctedBuyer.organizationId, name: correctedBuyer.name, nip: correctedBuyer.nip,
    street: correctedBuyer.street, postal_code: correctedBuyer.postalCode, city: correctedBuyer.city,
    country: correctedBuyer.countryCode, email: originalInvoice?.buyer_email || '', phone: originalInvoice?.buyer_phone || '',
    bank_name: '', bank_account: '',
  } : sourceBuyer ? {
    id: sourceBuyer.organization_id || '', name: sourceBuyer.buyer_name || '', nip: sourceBuyer.buyer_nip || null,
    street: sourceBuyer.buyer_street || '', postal_code: sourceBuyer.buyer_postal_code || '', city: sourceBuyer.buyer_city || '',
    country: sourceBuyer.buyer_country || 'PL', email: sourceBuyer.buyer_email || '', phone: sourceBuyer.buyer_phone || '',
    bank_name: '', bank_account: '',
  } : organizations.find((organization) => organization.id === selectedOrgId);
  const eventJstLink = eventBuyerLink && linkedEvent && eventBuyerLink.eventId === linkedEvent.id ? eventBuyerLink.link : null;
  const expectedEventBuyerId = linkedEvent?.billing_arrangement && linkedEvent.billing_arrangement !== 'direct'
    ? linkedEvent.billing_organization_id : eventJstLink?.buyer.id || linkedEvent?.organization_id;
  const buyerDiffersFromEvent = Boolean(invoiceType !== 'corrective' && !sourceBuyer && expectedEventBuyerId
    && (buyerIsPrivatePerson || (selectedOrgId && selectedOrgId !== expectedEventBuyerId)));
  const buyerPreviewName = buyerIsPrivatePerson ? `${privateBuyer.firstName} ${privateBuyer.lastName}`.trim() : selectedBuyerOrganization?.name || '';
  const buyerPreviewAddress = buyerIsPrivatePerson
    ? [privateBuyer.street, [privateBuyer.postalCode, privateBuyer.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : [selectedBuyerOrganization?.street, [selectedBuyerOrganization?.postal_code, selectedBuyerOrganization?.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

  const handleRecipientChange = (draft: InvoiceRecipientDraft) => {
    partyEditRevision.current += 1;
    partiesPrefilledForEvent.current = selectedEventId || null;
    setRecipientPrefillError(null);
    setRecipientDraft(draft);
    setPartyDataConfirmed(false);
  };

  const handleCorrectedBuyerChange = (draft: InvoiceBuyerCorrectionDraft) => {
    setCorrectedBuyer(draft);
    setSelectedOrgId(draft.organizationId);
    setPartyDataConfirmed(false);
  };

  const handleCorrectionKindChange = (kind: 'amount' | 'party_data') => {
    setCorrectionKind(kind);
    setPartyDataConfirmed(false);
    if (kind === 'party_data') {
      setIsPaid(false);
      setSelectedOrgId(correctedBuyer.organizationId);
    } else if (originalInvoice) {
      setSelectedOrgId(originalInvoice.organization_id || '');
      if (originalRecipientDraft) setRecipientDraft(originalRecipientDraft);
    }
  };

  useEffect(() => {
    if (!selectedOrgId || buyerIsPrivatePerson || invoiceType === 'corrective' || sourceBuyer) {
      setSelectedBuyerLink(null);
      return;
    }
    let active = true;
    fetchInvoiceBuyerLink(selectedOrgId)
      .then((link) => { if (active) setSelectedBuyerLink(link); })
      .catch(() => { if (active) setSelectedBuyerLink(null); });
    return () => { active = false; };
  }, [selectedOrgId, buyerIsPrivatePerson, invoiceType, Boolean(sourceBuyer)]);

  useEffect(() => {
    if (employeeLoading || financeAccessLoading || !financeAccess?.canIssueInvoices) return;
    fetchData();
  }, [eventId, employeeLoading, advanceFrom, financeAccessLoading, financeAccess]);

  useEffect(() => {
    if (advanceFrom || invoiceType === 'corrective' || employeeLoading || financeAccessLoading || !financeAccess?.canIssueInvoices || !canUseInvoiceEvent(selectedEventId)) return;
    let active = true;
    const revision = itemEditRevision.current;
    setItemSources([]);
    setSelectedItemSource('manual');
    setPreferredItemSource(null);
    setAcceptedPricing(null);
    setPricingPrefillError(null);
    if (!selectedEventId) {
      setItemSourcesLoading(false);
      return;
    }
    setItemSourcesLoading(true);
    setItems([{ position_number: 1, name: '', unit: 'usł.', quantity: 1, price_net: 0, vat_rate: 23, vat_code: '23' }]);
    (async () => {
      try {
        const result = await loadInvoiceItemSourceChoices(selectedEventId);
        if (!active) return;
        setItemSources(result.choices);
        setPreferredItemSource(result.preferredId);
        setPricingPrefillError(result.warning || null);
        // Selecting a source or editing a title while loading is a user decision.
        if (itemEditRevision.current !== revision) return;
        const preferred = result.choices.find((choice) => choice.id === result.preferredId);
        if (preferred) {
          setItems(preferred.items.map((item) => ({ ...item })));
          setSelectedItemSource(preferred.id);
          setAcceptedPricing(preferred);
        } else {
          setItems([{ position_number: 1, name: `Obsługa techniczna — ${result.eventName}`, unit: 'usł.', quantity: 1, price_net: 0, vat_rate: 23, vat_code: '23' }]);
        }
      } catch (error) {
        if (active) setPricingPrefillError(error instanceof Error ? error.message : 'Nie udało się odczytać źródła pozycji.');
      } finally {
        if (active) setItemSourcesLoading(false);
      }
    })();
    return () => { active = false; };
  }, [selectedEventId, advanceFrom, invoiceType === 'corrective', employeeLoading, financeAccessLoading, financeAccess]);

  const selectItemSource = (sourceId: 'calculation' | 'offer' | 'manual') => {
    itemEditRevision.current += 1;
    setSelectedItemSource(sourceId);
    if (sourceId === 'manual') {
      setAcceptedPricing(null);
      return; // Preserve the user's current lines and amounts for manual editing.
    }
    const choice = itemSources.find((source) => source.id === sourceId);
    if (!choice) return;
    setItems(choice.items.map((item) => ({ ...item })));
    setAcceptedPricing(choice);
  };

  useEffect(() => {
    if (financeAccessLoading || !financeAccess?.canIssueInvoices) return;
    if (!selectedOrgId) {
      setOrganizationEvents([]);
      if (!selectedEventId) setSelectedEventId(eventId || '');
      return;
    }

    fetchOrganizationEvents(selectedOrgId, selectedEventId || eventId || '');
  }, [selectedOrgId, financeAccessLoading, financeAccess]);

  // Wypożyczenia do „Powiąż fakturę z: Wypożyczenie” — najpierw wybranego nabywcy, wybrane zawsze na liście.
  useEffect(() => {
    if (linkTarget !== 'rental' || eventId || advanceFrom || invoiceType === 'corrective'
      || financeAccessLoading || !financeAccess?.canIssueInvoices) return;
    let active = true;
    listRentalInvoiceOptions(supabase, {
      organization: buyerIsPrivatePerson ? null : selectedOrgId || null,
      contact: buyerIsPrivatePerson ? selectedIndividualId || null : null,
      keep: selectedRentalId || null,
    }).then((options) => {
      if (!active) return;
      setRentalOptions(options);
      setRentalOptionsError(null);
    }).catch((error) => {
      if (active) setRentalOptionsError(error instanceof Error ? error.message : 'Nie udało się pobrać wypożyczeń.');
    });
    return () => { active = false; };
  }, [linkTarget, selectedOrgId, selectedIndividualId, buyerIsPrivatePerson, invoiceType === 'corrective', financeAccessLoading, financeAccess]);

  useEffect(() => {
    if (financeAccessLoading || !financeAccess?.canIssueInvoices || !canUseInvoiceEvent(selectedEventId)) return;
    let active = true;

    (async () => {
      if (!selectedEventId) {
        setSettlementGroup(null);
        return;
      }

      const { data: membership, error: membershipError } = await supabase
        .from('event_settlement_group_members')
        .select('group_id')
        .eq('event_id', selectedEventId)
        .maybeSingle();

      if (!active) return;
      if (membershipError || !membership?.group_id) {
        setSettlementGroup(null);
        return;
      }

      const [groupResult, membersResult] = await Promise.all([
        supabase
          .from('event_settlement_groups')
          .select('id,name,primary_event_id')
          .eq('id', membership.group_id)
          .eq('status', 'active')
          .maybeSingle(),
        supabase
          .from('event_settlement_group_members')
          .select('event_id')
          .eq('group_id', membership.group_id),
      ]);

      if (!active) return;
      if (!groupResult.data || !membersResult.data?.length) {
        setSettlementGroup(null);
        return;
      }

      const memberIds = membersResult.data.map((member) => member.event_id)
        .filter((id) => canUseInvoiceEvent(id));
      if (!memberIds.length) { setSettlementGroup(null); return; }
      const { data: memberEvents } = await supabase
        .from('events')
        .select('id,name,event_date')
        .in('id', memberIds)
        .order('event_date', { ascending: true });

      if (!active) return;
      setSettlementGroup({
        ...groupResult.data,
        events: (memberEvents || []) as SettlementGroupContext['events'],
      });
    })();

    return () => {
      active = false;
    };
  }, [selectedEventId, financeAccessLoading, financeAccess]);

  const applyEventCompany = (event: EventOption | null, companies: MyCompany[]) => {
    // Re-fetching context must not undo an explicit choice made in this form.
    if (event && companyPrefilledForEvent.current === event.id) return;
    companyPrefilledForEvent.current = event?.id || null;
    const companyId = event?.my_company_id || '';
    const available = companies.some((company) => company.id === companyId);
    setSelectedCompanyId(available ? companyId : '');
    setEventCompanyMessage(!event
      ? 'Nie udało się odczytać działalności eventu. Sprawdź dane eventu przed wyborem firmy wystawiającej.'
      : !companyId
        ? 'Event nie ma przypisanej działalności. Wybierz firmę wystawiającą fakturę.'
        : !available
          ? 'Działalność przypisana do eventu jest nieaktywna lub nie masz uprawnień do wystawiania jej faktur. Nie wybrano innej firmy automatycznie.'
          : null);
  };

  const applyEventContext = (event: EventOption | null) => {
    setLinkedEvent(event);
    setServiceRecipientOrganizationId(event?.organization_id || '');
    setServiceRecipientContactId(event?.contact_person_id || '');
  };

  const fetchEventContext = async (linkedEventId: string, syncRecipients = true) => {
    const partyRevision = partyEditRevision.current;
    if (!financeAccess?.canIssueInvoices || !canUseInvoiceEvent(linkedEventId)) {
      applyEventContext(null);
      return null;
    }
    if (!linkedEventId) {
      applyEventContext(null);
      return null;
    }

    const { data, error } = await supabase
      .from('events')
      .select(
        'id,name,event_date,my_company_id,organization_id,contact_person_id,billing_arrangement,billing_organization_id',
      )
      .eq('id', linkedEventId)
      .maybeSingle();

    if (error) {
      console.error('Error fetching invoice event context:', error);
      return null;
    }

    const event = (data as EventOption | null) || null;
    let buyerLink: InvoiceBuyerLink | null = null;
    if (event?.organization_id && (event.billing_arrangement || 'direct') === 'direct') {
      buyerLink = await fetchInvoiceBuyerLink(event.organization_id).catch((linkError) => {
        console.error('Error fetching invoice buyer of event client:', linkError);
        return null;
      });
    }
    if (syncRecipients && partyRevision !== partyEditRevision.current) return event;
    setLinkedEvent(event);
    setEventBuyerLink(event ? { eventId: event.id, link: buyerLink } : null);
    if (syncRecipients && event && partyRevision === partyEditRevision.current
      && partiesPrefilledForEvent.current !== event.id) {
      partiesPrefilledForEvent.current = event.id;
      setServiceRecipientOrganizationId(event?.organization_id || '');
      setServiceRecipientContactId(event?.contact_person_id || '');
      const eventBillingArrangement = event?.billing_arrangement || 'direct';
      setBillingArrangement(eventBillingArrangement);
      const buyerId = eventBillingArrangement !== 'direct'
        ? event.billing_organization_id || '' : buyerLink?.buyer.id || event.organization_id || '';
      setSelectedOrgId(buyerId);
      setBuyerOverrideConfirmed(false);
      setRecipientPrefillError(null);
      // Szkoła rozliczana na gminę: nabywca = gmina, odbiorca = szkoła (rola z karty, zwykle 8 — JST).
      const emptyRecipient = createEmptyInvoiceRecipientDraft();
      setRecipientDraft(event.organization_id && event.organization_id !== buyerId
        ? { ...emptyRecipient, mode: 'organization', organizationId: event.organization_id,
            data: { ...emptyRecipient.data, role: buyerLink && buyerLink.buyer.id === buyerId ? buyerLink.role : 2 } }
        : emptyRecipient);
    }
    return event;
  };

  const fetchOrganizationEvents = async (organizationId: string, preservedEventId = '') => {
    if (!financeAccess?.canIssueInvoices) return;
    if (financeAccess.scope === 'sales' && !financeAccess.soldEventIds.length) {
      setOrganizationEvents([]);
      return;
    }
    let query = supabase
      .from('events')
      .select(
        'id,name,event_date,my_company_id,organization_id,contact_person_id,billing_arrangement,billing_organization_id',
      )
      .eq('organization_id', organizationId)
      .order('event_date', { ascending: false });
    if (financeAccess.scope === 'sales') query = query.in('id', financeAccess.soldEventIds);
    const { data, error } = await query;

    if (error) {
      console.error('Error fetching organization events:', error);
      return;
    }

    const events = (data || []) as EventOption[];

    if (preservedEventId && !events.some((event) => event.id === preservedEventId)) {
      const preserved =
        linkedEvent?.id === preservedEventId
          ? linkedEvent
          : await fetchEventContext(preservedEventId, false);
      if (preserved) events.unshift(preserved);
    }

    setOrganizationEvents(events);
  };

  const handleEventChange = async (linkedEventId: string) => {
    const request = ++eventCompanyRequest.current;
    partyEditRevision.current += 1;
    partiesPrefilledForEvent.current = null;
    setBuyerOverrideConfirmed(false);
    const useEventCompany = !advanceFrom && invoiceType !== 'corrective';
    setSelectedEventId(linkedEventId);
    setBillingArrangement('direct');
    if (useEventCompany) {
      companyPrefilledForEvent.current = null;
      setEventCompanyMessage(null);
      setEventCompanyLoading(Boolean(linkedEventId));
      if (linkedEventId) setSelectedCompanyId('');
    }
    try {
      const event = await fetchEventContext(linkedEventId);
      if (request !== eventCompanyRequest.current) return;
      if (useEventCompany && linkedEventId) applyEventCompany(event, myCompanies);
    } catch (error) {
      if (request === eventCompanyRequest.current && useEventCompany && linkedEventId) {
        applyEventCompany(null, myCompanies);
      }
      console.error('Error loading event invoice company:', error);
    } finally {
      if (request === eventCompanyRequest.current) setEventCompanyLoading(false);
    }
  };

  /**
   * Dane faktury z wypożyczenia (`rental_invoice_prefill`): `all` — działalność, nabywca, data sprzedaży i pozycje,
   * `items` — tylko pozycje i data sprzedaży (zmiana rodzaju faktury, ponowne wczytanie).
   */
  const applyRental = async (rentalId: string, kind: RentalInvoice['kind'], scope: 'all' | 'items', companies: MyCompany[] = myCompanies) => {
    const request = ++rentalRequest.current;
    setSelectedRentalId(rentalId);
    setRentalKind(kind);
    setRentalError(null);
    if (!rentalId) {
      setRentalPrefill(null);
      setRentalLoading(false);
      return;
    }
    setRentalLoading(true);
    try {
      const prefill = await loadRentalInvoicePrefill(supabase, rentalId, kind);
      if (request !== rentalRequest.current) return;
      setRentalPrefill(prefill);
      if (scope === 'all') {
        // Działalność wypożyczenia; bez działalności — domyślna do sprawdzenia; bez uprawnień — bez wyboru za użytkownika.
        const companyId = prefill.company_id || '';
        if (companyId && companies.some((company) => company.id === companyId)) {
          setSelectedCompanyId(companyId);
          setEventCompanyMessage(null);
        } else if (companyId) {
          setSelectedCompanyId('');
          setEventCompanyMessage('Działalność wypożyczenia jest nieaktywna lub nie masz uprawnień do wystawiania jej faktur. Nie wybrano innej firmy automatycznie.');
        } else {
          setSelectedCompanyId((current) => current || companies.find((company) => company.is_default)?.id || companies[0]?.id || '');
          setEventCompanyMessage('Wypożyczenie nie ma przypisanej działalności — sprawdź firmę wystawiającą fakturę.');
        }
        // Nabywca z wypożyczenia: organizacja klienta albo osoba prywatna.
        partyEditRevision.current += 1;
        partiesPrefilledForEvent.current = null;
        setBuyerOverrideConfirmed(false);
        setBillingArrangement('direct');
        setRecipientDraft(createEmptyInvoiceRecipientDraft());
        setRecipientPrefillError(null);
        const organization = prefill.buyer.organization;
        const person = prefill.buyer.private;
        if (organization) {
          setBuyerIsPrivatePerson(false);
          setSelectedIndividualId('');
          setOrganizations((current) => (current.some((entry) => entry.id === organization.id) ? current : [{
            id: organization.id, name: organization.name, nip: organization.nip, street: organization.street || '',
            postal_code: organization.postal_code || '', city: organization.city || '', country: organization.country || 'PL',
            email: organization.email || '', phone: organization.phone || '', bank_name: '', bank_account: '',
          }, ...current]));
          setSelectedOrgId(organization.id);
        } else if (person) {
          setBuyerIsPrivatePerson(true);
          setSelectedOrgId('');
          setSelectedIndividualId(person.contact_id || '');
          setIndividualSearch('');
          setPrivateBuyer({
            firstName: person.first_name, lastName: person.last_name, street: person.street, postalCode: person.postal_code,
            city: person.city, email: person.email, phone: person.phone,
          });
        }
      }
      // Pozycje wybranego rodzaju faktury zastępują bieżące (po rabatach, stawka VAT wypożyczenia).
      itemEditRevision.current += 1;
      setItemSources([]);
      setPreferredItemSource(null);
      setSelectedItemSource('manual');
      setAcceptedPricing(null);
      setPricingPrefillError(null);
      if (prefill.items.length) {
        setItems(prefill.items.map((item, index) => ({ ...item, position_number: index + 1, vat_code: item.vat_code as InvoiceItem['vat_code'] })));
      }
      if (prefill.sale_date) setSaleDate(prefill.sale_date);
    } catch (error) {
      if (request !== rentalRequest.current) return;
      setRentalPrefill(null);
      setRentalError(rentalErrorMessage(error, 'Nie udało się odczytać wypożyczenia.'));
    } finally {
      if (request === rentalRequest.current) setRentalLoading(false);
    }
  };

  /** „Powiąż fakturę z”: event i wypożyczenie wykluczają się — przełączenie odpina poprzedni wybór (pozycje zostają). */
  const handleLinkTargetChange = async (target: 'event' | 'rental') => {
    if (target === linkTarget) return;
    setLinkTarget(target);
    if (target === 'rental') {
      if (selectedEventId) await handleEventChange('');
      return;
    }
    rentalRequest.current += 1;
    setSelectedRentalId('');
    setRentalPrefill(null);
    setRentalError(null);
    setRentalLoading(false);
  };

  const rentalOptionLabel = (option: RentalInvoiceOption) => {
    const invoiced = option.invoiced.length ? ` · faktura: ${option.invoiced.map((kind) => RENTAL_INVOICE_KIND_LABELS[kind].toLowerCase()).join(', ')}` : '';
    return `${option.number} · ${option.client_name}${option.title ? ` — ${option.title}` : ''} · ${rentalDate(option.starts_at)} – ${rentalDate(option.ends_at)}${invoiced}`;
  };

  const handleBuyerSelect = (organizationId: string) => {
    partyEditRevision.current += 1;
    partiesPrefilledForEvent.current = selectedEventId || eventId || null;
    setSelectedOrgId(organizationId);
    setBuyerOverrideConfirmed(false);

    if (!selectedEventId || !serviceRecipientOrganizationId) return;
    if (organizationId === serviceRecipientOrganizationId || organizationId === eventJstLink?.buyer.id) {
      setBillingArrangement('direct');
    } else if (billingArrangement === 'direct') {
      setBillingArrangement('other');
    }
  };

  /** Podpowiedź z karty organizacji: wystaw na nabywcę (np. gminę), a wybraną jednostkę wpisz jako odbiorcę. */
  const applySelectedBuyerLink = () => {
    if (!selectedBuyerLink) return;
    const unitId = selectedBuyerLink.unitOrganizationId;
    const empty = createEmptyInvoiceRecipientDraft();
    handleBuyerSelect(selectedBuyerLink.buyer.id);
    handleRecipientChange({ ...empty, mode: 'organization', organizationId: unitId,
      data: { ...empty.data, role: selectedBuyerLink.role } });
  };

  const handleBillingArrangementChange = (arrangement: BillingArrangement) => {
    partyEditRevision.current += 1;
    partiesPrefilledForEvent.current = selectedEventId || null;
    setBuyerOverrideConfirmed(false);
    setBillingArrangement(arrangement);
    setBuyerIsPrivatePerson(false);

    if (arrangement === 'direct' && serviceRecipientOrganizationId) {
      setSelectedOrgId(eventJstLink?.buyer.id || serviceRecipientOrganizationId);
    } else if (
      arrangement !== 'direct' &&
      selectedOrgId === serviceRecipientOrganizationId
    ) {
      setSelectedOrgId('');
    }
  };

  useEffect(() => {
    if (
      urlType === 'corrective' &&
      urlRelated &&
      !urlRelatedLoaded &&
      myCompanies.length > 0 &&
      availableInvoices.length > 0
    ) {
      setUrlRelatedLoaded(true);
      handleSelectOriginalInvoice(urlRelated);
    }
  }, [urlType, urlRelated, urlRelatedLoaded, organizations, myCompanies, availableInvoices]);

  const handleSelectOriginalInvoice = async (invoiceId: string) => {
    if (!financeAccess?.canIssueInvoices) return;
    setOriginalInvoiceLoading(true);
    try {
    partyEditRevision.current += 1;
    setOriginalInvoice(null);
    setOriginalRecipientDraft(null);
    setPartyDataConfirmed(false);
    setRecipientPrefillError(null);
    setRecipientDraft(createEmptyInvoiceRecipientDraft());
    setRelatedInvoiceId(invoiceId);
    if (!invoiceId) {
      setCorrectedInvoiceNumber('');
      setCorrectedInvoiceIssueDate('');
      setCorrectedInvoiceKsefNumber('');
      setCorrectedInvoiceWasInKsef(false);
      return;
    }

    let originalQuery = supabase
      .from('invoices')
      .select('*, invoice_items(*)')
      .eq('id', invoiceId);
    if (financeAccess.scope === 'sales') originalQuery = originalQuery.in('created_by', [financeAccess.employeeId, financeAccess.authUserId]);
    const { data: origInvoice } = await originalQuery.maybeSingle();

    if (origInvoice) {
      setOriginalInvoice(origInvoice);
      setCorrectedBuyer(buyerCorrectionDraftFromInvoice(origInvoice));
      partiesPrefilledForEvent.current = origInvoice.event_id || null;
      try {
        const savedRecipient = recipientDraftFromInvoice(origInvoice);
        setRecipientDraft(savedRecipient);
        setOriginalRecipientDraft(savedRecipient);
      } catch (error) {
        setRecipientPrefillError(error instanceof Error ? error.message : 'Nie można odczytać zapisanych danych odbiorcy faktury korygowanej.');
      }
      setBuyerIsPrivatePerson(Boolean(origInvoice.buyer_is_private_person));
      const [firstName = '', ...lastName] = String(origInvoice.buyer_name || '').split(' ');
      setPrivateBuyer({ firstName, lastName: lastName.join(' '), street: origInvoice.buyer_street || '',
        postalCode: origInvoice.buyer_postal_code || '', city: origInvoice.buyer_city || '',
        email: origInvoice.buyer_email || '', phone: origInvoice.buyer_phone || '' });
      setCorrectedInvoiceNumber(origInvoice.invoice_number || '');
      setCorrectedInvoiceIssueDate(origInvoice.issue_date || '');
      setSelectedOrgId(origInvoice.organization_id || '');
      setSelectedCompanyId(origInvoice.my_company_id || '');
      setSelectedEventId(origInvoice.event_id || '');
      setBillingArrangement(origInvoice.billing_arrangement || 'direct');
      setServiceRecipientOrganizationId(origInvoice.service_recipient_organization_id || '');
      setServiceRecipientContactId(origInvoice.service_recipient_contact_id || '');

      if (origInvoice.event_id) {
        await fetchEventContext(origInvoice.event_id, false);
      } else {
        setLinkedEvent(null);
      }

      if (origInvoice.sale_date) {
        setSaleDate(origInvoice.sale_date.split('T')[0]);
      }

      const { data: ksefRecord } = await supabase
        .from('ksef_invoices')
        .select('ksef_reference_number')
        .eq('invoice_id', invoiceId)
        .eq('sync_status', 'synced')
        .maybeSingle();

      const originalKsefNumber = ksefRecord?.ksef_reference_number || origInvoice.ksef_reference_number;
      if (originalKsefNumber) {
        setCorrectedInvoiceKsefNumber(originalKsefNumber);
        setCorrectedInvoiceWasInKsef(true);
      } else {
        setCorrectedInvoiceKsefNumber('');
        setCorrectedInvoiceWasInKsef(false);
      }

      if (origInvoice.invoice_items?.length > 0) {
        const sortedItems = [...origInvoice.invoice_items].sort(
          (a: any, b: any) => (a.position_number ?? 0) - (b.position_number ?? 0),
        );
        setItems(
          sortedItems.map((item: any) => {
            const beforeQuantity = Number(item.quantity ?? 0);
            const beforePriceNet = Number(item.price_net ?? 0);
            const beforeValueNet = Number(item.value_net ?? beforeQuantity * beforePriceNet);
            const beforeVatAmount = Number(
              item.vat_amount ?? Math.round(beforeValueNet * Number(item.vat_rate ?? 0)) / 100,
            );
            const beforeValueGross = Number(item.value_gross ?? beforeValueNet + beforeVatAmount);

            return {
              position_number: item.position_number,
              name: item.name,
              unit: item.unit,
              quantity: beforeQuantity,
              price_net: beforePriceNet,
              vat_rate: item.vat_rate,
              vat_code: (item.vat_code || String(item.vat_rate || 23)) as InvoiceItem['vat_code'],
              vat_exemption_reason: item.vat_exemption_reason || '',

              before_quantity: beforeQuantity,
              before_price_net: beforePriceNet,
              before_value_net: beforeValueNet,
              before_vat_amount: beforeVatAmount,
              before_value_gross: beforeValueGross,

              after_quantity: beforeQuantity,
              after_price_net: beforePriceNet,
              after_value_net: beforeValueNet,
              after_vat_amount: beforeVatAmount,
              after_value_gross: beforeValueGross,
            };
          }),
        );
      }
    } else {
      showSnackbar('Nie udało się odczytać faktury korygowanej. Nie podstawiono danych z innego źródła.', 'error');
    }
    } finally {
      setOriginalInvoiceLoading(false);
    }
  };

  const fetchBusinessClients = async () => {
    const requestId = ++organizationsRequest.current;
    setOrganizationsLoading(true);
    setOrganizationsError(null);
    try {
      const [{ data, error }, aliases] = await Promise.all([
        supabase.rpc('get_business_clients'),
        supabase.from('organizations').select('id, alias'),
      ]);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('Nieprawidłowa odpowiedź listy organizacji.');
      if (requestId !== organizationsRequest.current) return;
      // Alias tylko do wyszukiwania nabywcy — na fakturze pełna nazwa.
      const aliasById = new Map(((aliases.data || []) as Array<{ id: string; alias: string | null }>).map((row) => [row.id, row.alias]));
      setOrganizations(data.map((client: any) => ({
        id: client.id, name: client.name, alias: aliasById.get(client.id) ?? null, nip: client.nip,
        street: client.address, postal_code: client.postal_code, city: client.city,
        country: client.country || 'PL', client_type: client.client_type,
        email: client.email, phone: client.phone, bank_name: client.bank_name, bank_account: client.bank_account,
      })));
    } catch (error) {
      if (requestId !== organizationsRequest.current) return;
      console.error('Error fetching invoice buyer organizations:', error);
      setOrganizations([]);
      setOrganizationsError('Nie udało się pobrać organizacji z CRM. Spróbuj ponownie lub wpisz dane ręcznie.');
    } finally {
      if (requestId === organizationsRequest.current) setOrganizationsLoading(false);
    }
  };

  const fetchData = async () => {
    if (!financeAccess?.canIssueInvoices) return;
    const issuerRequest = eventId && !advanceFrom && invoiceType !== 'corrective'
      ? ++eventCompanyRequest.current : null;
    if (issuerRequest !== null) setEventCompanyLoading(true);
    if (advanceFrom) {
      setAdvancePrefillLoading(true);
      setAdvancePrefillError(null);
      setNextAdvanceContext(null);
    }
    try {
      let invoiceQuery = supabase
        .from('invoices')
        .select('id, invoice_number, invoice_type, issue_date, total_gross, buyer_name, status, my_company_id')
        .neq('invoice_type', 'corrective')
        .in('status', ['issued', 'sent', 'paid'])
        .order('issue_date', { ascending: false });
      if (financeAccess.scope === 'sales') invoiceQuery = invoiceQuery.in('created_by', [financeAccess.employeeId, financeAccess.authUserId]);
      const [settingsRes, , companiesRes, allInvoicesRes, individualContactsRes] =
        await Promise.all([
          supabase.rpc('get_invoice_settings_for_creation'),
          fetchBusinessClients(),
          supabase
            .from('my_companies')
            .select('*')
            .eq('is_active', true)
            .order('is_default', { ascending: false }),
          invoiceQuery,
          supabase
            .from('contacts')
            .select(
              'id, first_name, last_name, full_name, email, phone, mobile, address, street, postal_code, city',
            )
            .eq('contact_type', 'individual')
            .order('last_name', { ascending: true }),
        ]);

      if (settingsRes.error) {
        console.error('Error fetching invoice settings:', settingsRes.error);
        throw new Error(
          'Brak uprawnień do tworzenia faktur. Wymagane: invoices_manage lub finances_manage',
        );
      }
      if (companiesRes.error) throw new Error('Nie udało się wczytać działalności dostępnych do wystawienia faktury.');

      if (settingsRes.data && settingsRes.data.length > 0) {
        setSettings(settingsRes.data[0]);

        const defaultMethod = settingsRes.data[0]?.default_payment_method;
        if (defaultMethod) {
          setPaymentMethod(defaultMethod);
        }
      }

      setIndividualContacts(
        individualContactsRes.data?.map((c: any) => ({
          id: c.id,
          first_name: c.first_name,
          last_name: c.last_name,
          full_name: c.full_name,
          email: c.email,
          phone: c.phone || c.mobile,
          address: c.address || '',
          street: c.street || c.address || '',
          postal_code: c.postal_code || '',
          city: c.city || '',
        })) || [],
      );

      let finalCompaniesList: MyCompany[] = [];

      if (companiesRes.data) {
        // Fakturę wystawia działalność (firma z NIP) — marka bez NIP (np. Event Rulers) nie.
        let companiesList = financeEntities(companiesRes.data as MyCompany[]);

        if (!isAdmin) {
          // Wystawianie faktur: działalności z poziomem ≥ „Wystawianie faktur” albo z zakresu „Faktury za własne eventy”.
          companiesList = companiesList.filter((company) => canIssueInvoiceInCompany(financeAccess, company.id));
        }

        finalCompaniesList = companiesList;
        setMyCompanies(companiesList);

        /**
         * WAŻNE:
         * Nie nadpisujemy firmy, jeśli user już coś wybrał.
         * Dzięki temu select nie wraca do domyślnej działalności.
         */
        setSelectedCompanyId((prev) => {
          if (prev) return prev;
          // The linked event (or source invoice) takes precedence over defaults.
          // Keep this empty until its company is known, including invoice numbering.
          if (eventId || selectedEventId || advanceFrom || urlRentalId) return '';

          const defaultCompany = companiesList.find((c) => c.is_default);
          return defaultCompany?.id || companiesList[0]?.id || '';
        });
      }

      if (allInvoicesRes.data) {
        setAvailableInvoices(allInvoicesRes.data);
      }

      if (advanceFrom) {
        const context = await getNextAdvanceContext(advanceFrom);
        const source = context.source;
        if (!finalCompaniesList.some((company) => company.id === source.my_company_id)) {
          throw new Error('Brak uprawnień do przygotowania kolejnej zaliczki dla firmy z dokumentu źródłowego.');
        }
        if (context.remainingGross <= 0) {
          throw new Error('Zaliczki obejmują już pełną wartość zamówienia. Możesz przygotować fakturę końcową.');
        }
        await fetchEventContext(source.event_id || '', false);
        setInvoiceType('advance');
        setNextAdvanceContext(context);
        setItems(context.orderItems.map((item) => ({ ...item, vat_code: item.vat_code as InvoiceItem['vat_code'] })));
        setSelectedCompanyId(source.my_company_id);
        setSelectedOrgId(source.organization_id || '');
        setSelectedEventId(source.event_id || '');
        setBillingArrangement(source.billing_arrangement || 'direct');
        setServiceRecipientOrganizationId(source.service_recipient_organization_id || '');
        setServiceRecipientContactId(source.service_recipient_contact_id || '');
        partiesPrefilledForEvent.current = source.event_id || null;
        setRecipientDraft(recipientDraftFromInvoice(source));
        setRecipientPrefillError(null);
        setBuyerIsPrivatePerson(Boolean(source.buyer_is_private_person));
        setSelectedIndividualId(source.buyer_contact_id || '');
        const [firstName = '', ...lastName] = String(source.buyer_name || '').split(' ');
        setPrivateBuyer({ firstName, lastName: lastName.join(' '), street: source.buyer_street || '',
          postalCode: source.buyer_postal_code || '', city: source.buyer_city || '',
          email: source.buyer_email || '', phone: source.buyer_phone || '' });
        if (source.organization_id) {
          setOrganizations((current) => [{
            id: source.organization_id, name: source.buyer_name || '', nip: source.buyer_nip || null,
            street: source.buyer_street || '', postal_code: source.buyer_postal_code || '',
            city: source.buyer_city || '', email: source.buyer_email || '', phone: source.buyer_phone || '',
            bank_name: '', bank_account: '',
          }, ...current.filter((organization) => organization.id !== source.organization_id)]);
        }
        // A new deposit has its own amount and receipt confirmation.
        setAdvancePercent(0);
        setIsPaid(false);
        setPaidDate(new Date().toISOString().split('T')[0]);
        setSimplifiedInvoice(false);
        setAcceptedPricing(null);
        setPricingPrefillError(null);
        if (source.sale_date) setSaleDate(source.sale_date.split('T')[0]);
        return;
      }

      if (eventId && invoiceType !== 'corrective') {
        setSelectedEventId(eventId);
        const context = await fetchEventContext(eventId);
        if (issuerRequest !== null && issuerRequest === eventCompanyRequest.current) {
          applyEventCompany(context, finalCompaniesList);
        }
        if (context?.event_date) setSaleDate(context.event_date.split('T')[0]);
      }

      if (urlRentalId && !urlRentalApplied.current && invoiceType !== 'corrective') {
        urlRentalApplied.current = true;
        await applyRental(urlRentalId, urlRentalKind, 'all', finalCompaniesList);
      }
    } catch (err: any) {
      console.error('Error fetching data:', err);
      if (advanceFrom) setAdvancePrefillError(err.message || 'Nie udało się przygotować kolejnej zaliczki.');
      if (issuerRequest !== null && issuerRequest === eventCompanyRequest.current) {
        setSelectedCompanyId('');
        setEventCompanyMessage('Nie udało się ustalić firmy wystawiającej na podstawie eventu. Odśwież formularz, aby ponownie wczytać dane.');
      }
      showSnackbar(err.message || 'Błąd podczas ładowania danych', 'error');
    } finally {
      if (advanceFrom) setAdvancePrefillLoading(false);
      if (issuerRequest !== null && issuerRequest === eventCompanyRequest.current) setEventCompanyLoading(false);
    }
  };

  const handleSelectIndividual = (contactId: string) => {
    setSelectedIndividualId(contactId);

    const contact = individualContacts.find((c) => c.id === contactId);
    if (!contact) return;

    setPrivateBuyer({
      firstName: contact.first_name || '',
      lastName: contact.last_name || '',
      street: contact.street || '',
      postalCode: contact.postal_code || '',
      city: contact.city || '',
      email: contact.email || '',
      phone: contact.phone || '',
    });
  };

  const isCashPayment =
    paymentMethod === 'Gotówka' || paymentMethod === 'Karta' || paymentMethod === 'BLIK';

  const calculatePaymentDueDate = () => {
    return getInvoicePaymentDueDate(issueDate, paymentDays) || '';
  };

  const calculateItemValues = (item: InvoiceItem) => {
    const vatRate = Number(item.vat_rate ?? 0);

    if (invoiceType === 'corrective') {
      const afterQty = Number(item.quantity ?? 0);
      const afterPrice = Number(item.price_net ?? 0);
      const afterNet = Number((afterQty * afterPrice).toFixed(2));
      const afterVat = Number((Math.round(afterNet * vatRate) / 100).toFixed(2));
      const afterGross = Number((afterNet + afterVat).toFixed(2));

      const beforeNet = Number(item.before_value_net ?? 0);
      const beforeVat = Number(item.before_vat_amount ?? 0);
      const beforeGross = Number(item.before_value_gross ?? beforeNet + beforeVat);

      const valueNet = Number((afterNet - beforeNet).toFixed(2));
      const vatAmount = Number((afterVat - beforeVat).toFixed(2));
      const valueGross = Number((afterGross - beforeGross).toFixed(2));

      return { valueNet, vatAmount, valueGross };
    }

    const valueNet = Number((Number(item.quantity ?? 0) * Number(item.price_net ?? 0)).toFixed(2));
    const vatAmount = Number((Math.round(valueNet * vatRate) / 100).toFixed(2));
    const valueGross = Number((valueNet + vatAmount).toFixed(2));

    return { valueNet, vatAmount, valueGross };
  };

  const calculateTotalsFor = (invoiceItems: InvoiceItem[]) => {
    let totalNet = 0;
    let totalVat = 0;
    let totalGross = 0;

    invoiceItems.forEach((item) => {
      const { valueNet, vatAmount, valueGross } = calculateItemValues(item);
      totalNet += valueNet;
      totalVat += vatAmount;
      totalGross += valueGross;
    });

    return { totalNet, totalVat, totalGross };
  };

  const calculateTotals = () => calculateTotalsFor(getItemsForInvoice());

  const addItem = () => {
    itemEditRevision.current += 1;
    setItems([
      ...items,
      {
        position_number: items.length + 1,
        name: '',
        unit: 'szt.',
        quantity: 1,
        price_net: 0,
        vat_rate: 23,
        vat_code: '23',
        before_value_net: 0,
        after_value_net: 0,
        before_vat_amount: 0,
      },
    ]);
  };

  const removeItem = (index: number) => {
    itemEditRevision.current += 1;
    const newItems = items.filter((_, i) => i !== index);
    newItems.forEach((item, i) => (item.position_number = i + 1));
    setItems(newItems);
  };

  const updateItem = (index: number, field: keyof InvoiceItem, value: any) => {
    itemEditRevision.current += 1;
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    setItems(newItems);
  };

  const getCombinedItemsError = () => {
    if (!items.length) return 'Dodaj przynajmniej jedną pozycję stanowiącą podstawę kwoty.';
    if (new Set(items.map((item) => `${item.vat_code}|${item.vat_rate}|${item.vat_exemption_reason || ''}`)).size > 1) {
      return 'Jedna pozycja zbiorcza nie może łączyć różnych stawek lub podstaw VAT. Zachowaj pozycje szczegółowe.';
    }
    const source = calculateTotalsFor(items);
    const combinedVat = round2(round2(source.totalNet) * Number(items[0].vat_rate) / 100);
    if (Math.abs(combinedVat - round2(source.totalVat)) > 0.001) {
      return 'Scalenie zmieniłoby VAT przez zaokrąglenia. Zachowaj pozycje szczegółowe, aby nie zmienić uzgodnionej kwoty.';
    }
    return null;
  };

  const getItemsForInvoice = () => {
    if (invoiceType === 'corrective' || !simplifiedInvoice || getCombinedItemsError()) {
      return items;
    }

    // Sumuj wszystkie pozycje w jedną
    const totalNet = items.reduce((sum, item) => {
      const { valueNet } = calculateItemValues(item);
      return sum + valueNet;
    }, 0);

    // Zwróć jedną pozycję z sumą i nową nazwą
    return [
      {
        position_number: 1,
        name: simplifiedServiceName,
        unit: 'usł.',
        quantity: 1,
        price_net: Math.round(totalNet * 100) / 100,
        vat_rate: items[0]?.vat_rate ?? 23,
        vat_code: items[0]?.vat_code ?? ('23' as const),
        vat_exemption_reason: items[0]?.vat_exemption_reason,
        before_value_net: 0,
        after_value_net: 0,
      },
    ];
  };

  const getAdvancePaymentItems = (orderItems: InvoiceItem[], percent = advancePercent) => {
    const ratio = percent / 100;
    return orderItems.map((item) => ({
      ...item,
      price_net: round2(Number(item.price_net) * ratio),
    }));
  };

  const handleBuyerAdded = async (buyerId: string) => {
    await fetchData();
    handleBuyerSelect(buyerId);
  };

  const buildInvoiceFooterText = () => {
    if (invoiceType === 'corrective') {
      const issueDateText = correctedInvoiceIssueDate
        ? new Date(correctedInvoiceIssueDate).toLocaleDateString('pl-PL')
        : 'brak daty';
  
      return `Faktura korygująca odnosi się do faktury ${correctedInvoiceNumber || '-'} z dnia ${issueDateText}. Przyczyna korekty: ${
        correctionReason || '-'
      }.`;
    }
  
    if (!includeDefaultFooterNote) {
      return null;
    }
  
    return invoiceNote.trim() || null;
  };

  const handleSubmit = async () => {
    if (invoiceType === 'corrective' && originalInvoiceLoading) {
      showSnackbar('Poczekaj na odczyt faktury pierwotnej, danych stron i numeru KSeF.', 'warning');
      return;
    }
    if (eventCompanyLoading) {
      showSnackbar('Poczekaj na wczytanie działalności przypisanej do eventu.', 'warning');
      return;
    }
    if (!financeAccess?.canIssueInvoices || !canUseInvoiceEvent(selectedEventId)) {
      showSnackbar('Nie masz uprawnień do wystawienia faktury dla tego eventu.', 'error');
      return;
    }
    if (ownEventOnly && !selectedEventId) {
      showSnackbar('Fakturę możesz wystawić tylko za event ze swojej sprzedaży — wybierz event.', 'warning');
      return;
    }
    if ((!isPartyDataCorrection && !isPaid && !calculatePaymentDueDate())
      || (isPartyDataCorrection && !getInvoicePaymentDueDate(issueDate, '0'))) {
      showSnackbar('Podaj poprawną datę wystawienia i termin płatności w pełnych dniach (0 lub więcej).', 'error');
      return;
    }
    if (!advanceFrom && invoiceType !== 'corrective' && itemSourcesLoading) {
      showSnackbar('Poczekaj na wczytanie źródeł pozycji i kwot eventu.', 'warning');
      return;
    }
    if (rentalLinkActive && rentalLoading) {
      showSnackbar('Poczekaj na wczytanie danych wypożyczenia.', 'warning');
      return;
    }
    if (rentalLinkActive && !rentalPrefill) {
      showSnackbar(rentalError || 'Nie udało się odczytać wypożyczenia. Wybierz je ponownie albo zmień powiązanie na event.', 'error');
      return;
    }
    if (advanceFrom && (advancePrefillLoading || advancePrefillError || !nextAdvanceContext)) {
      showSnackbar(advancePrefillError || 'Poczekaj na wczytanie zamówienia i wcześniejszych zaliczek.', 'error');
      return;
    }
    if (!selectedCompanyId) {
      showSnackbar('Wybierz firmę wystawiającą fakturę', 'error');
      return;
    }
    if (buyerDiffersFromEvent && !buyerOverrideConfirmed) {
      showSnackbar('Wybrany nabywca różni się od nabywcy przypisanego do rozliczenia eventu. Sprawdź obie strony i potwierdź zmianę w formularzu.', 'warning');
      return;
    }

    if (isPartyDataCorrection) {
      if (!originalInvoice || originalInvoice.is_proforma || !['vat', 'advance', 'final'].includes(originalInvoice.invoice_type)
        || ['draft', 'cancelled', 'proforma'].includes(originalInvoice.status) || originalInvoice.buyer_is_private_person) {
        showSnackbar('Korektę danych można przygotować do wystawionej faktury VAT, zaliczkowej lub końcowej z polskim NIP nabywcy.', 'error');
        return;
      }
      const originalNip = normalizeCorrectionNip(originalInvoice.buyer_nip);
      const nipChecksum = [6, 5, 7, 2, 3, 4, 5, 6, 7].reduce((sum, weight, index) => sum + Number(originalNip[index]) * weight, 0) % 11;
      if (!/^\d{10}$/.test(originalNip) || nipChecksum !== Number(originalNip[9]) || normalizeCorrectionNip(correctedBuyer.nip) !== originalNip) {
        showSnackbar('Korekta danych nie może zmieniać podatnika. Wymagany jest ten sam poprawny polski NIP co na fakturze pierwotnej.', 'error');
        return;
      }
      if (correctedBuyer.source === 'organization' && !correctedBuyer.organizationId) {
        showSnackbar('Wybierz organizację nabywcy z tym samym NIP lub przełącz na dane wpisane ręcznie.', 'error');
        return;
      }
      if (![correctedBuyer.name, correctedBuyer.street, correctedBuyer.postalCode, correctedBuyer.city].every((part) => part.trim())
        || !/^[A-Z]{2}$/.test(correctedBuyer.countryCode)) {
        showSnackbar('Uzupełnij pełną nazwę i adres nabywcy po korekcie oraz dwuliterowy kod kraju.', 'error');
        return;
      }
      if (!originalRecipientDraft || validateInvoiceRecipientDraft(originalRecipientDraft).length) {
        showSnackbar('Brakuje wiarygodnych zapisanych danych odbiorcy sprzed korekty. Nie pobieramy ich automatycznie z obecnej karty organizacji.', 'error');
        return;
      }
      const comparableBuyer = (buyer: InvoiceBuyerCorrectionDraft) => JSON.stringify([
        buyer.name.trim(), normalizeCorrectionNip(buyer.nip), buyer.street.trim(), buyer.postalCode.trim(), buyer.city.trim(), buyer.countryCode.trim(),
      ]);
      const comparableRecipient = (recipient: InvoiceRecipientDraft) => recipient.mode === 'same_as_buyer' ? 'null' : JSON.stringify([
        recipient.data.name.trim(), normalizeCorrectionNip(recipient.data.nip), recipient.data.internalId.trim(), recipient.data.street.trim(),
        recipient.data.postalCode.trim(), recipient.data.city.trim(), recipient.data.countryCode.trim(),
      ]);
      if (comparableBuyer(correctedBuyer) === comparableBuyer(buyerCorrectionDraftFromInvoice(originalInvoice))
        && comparableRecipient(recipientDraft) === comparableRecipient(originalRecipientDraft)) {
        showSnackbar('Nie zmieniono danych nabywcy ani odbiorcy. Wprowadź poprawne dane po korekcie.', 'warning');
        return;
      }
      if (!partyDataConfirmed) {
        showSnackbar('Sprawdź tabelę danych przed i po korekcie oraz potwierdź poprawność zmian.', 'warning');
        return;
      }
    }

    const recipientErrors = validateInvoiceRecipientDraft(recipientDraft);
    if (recipientPrefillError || recipientErrors.length) {
      showSnackbar(recipientPrefillError || recipientErrors.join(' '), 'error');
      return;
    }

    if (selectedEventId && billingArrangement !== 'direct' && buyerIsPrivatePerson) {
      showSnackbar('Hotel lub pośrednik musi być wybrany jako organizacja.', 'error');
      return;
    }

    if (buyerIsPrivatePerson && !nextAdvanceContext) {
      if (
        !privateBuyer.firstName.trim() ||
        !privateBuyer.lastName.trim() ||
        !privateBuyer.street.trim() ||
        !privateBuyer.postalCode.trim() ||
        !privateBuyer.city.trim()
      ) {
        showSnackbar(
          'Uzupełnij dane osoby prywatnej: imię, nazwisko, adres, kod pocztowy i miasto.',
          'error',
        );
        return;
      }
    } else if (!buyerIsPrivatePerson && !selectedOrgId && !nextAdvanceContext && !isPartyDataCorrection) {
      showSnackbar('Wybierz nabywcę', 'error');
      return;
    }

    if (
      !isPartyDataCorrection && selectedEventId &&
      billingArrangement !== 'direct' &&
      selectedOrgId === serviceRecipientOrganizationId
    ) {
      showSnackbar('Wybierz hotel lub inną organizację, która będzie nabywcą faktury.', 'error');
      return;
    }

    if (!invoiceNumber.trim()) {
      showSnackbar('Numer faktury jest wymagany', 'error');
      return;
    }

    if (invoiceType === 'corrective') {
      if (!relatedInvoiceId || !originalInvoice) {
        showSnackbar('Wybierz fakturę do korekty', 'error');
        return;
      }

      if (!correctionReason.trim()) {
        showSnackbar('Podaj przyczynę korekty', 'error');
        return;
      }

      if (!isPartyDataCorrection && items.some((item) => !item.name.trim())) {
        showSnackbar('Wypełnij nazwy wszystkich pozycji faktury', 'error');
        return;
      }
    } else if (!items.length ||
      items.some(
        (item) =>
          (!simplifiedInvoice && !item.name.trim()) ||
          !Number.isFinite(Number(item.quantity)) ||
          Number(item.quantity) <= 0 ||
          !Number.isFinite(Number(item.price_net)) ||
          Number(item.price_net) < 0,
      )
    ) {
      showSnackbar('Wypełnij wszystkie pozycje faktury', 'error');
      return;
    }

    if (!isPartyDataCorrection && items.some((item) => item.vat_code === 'zw' && !item.vat_exemption_reason?.trim())) {
      showSnackbar('Podaj podstawę prawną dla każdej pozycji zwolnionej z VAT.', 'error');
      return;
    }

    if (!isPartyDataCorrection && items.some((item) => item.vat_code === '0' || item.vat_code === 'np')) {
      showSnackbar('Dla 0% wybierz rodzaj transakcji (krajowa, WDT lub eksport), a dla „np.” wybierz np I albo np II.', 'error');
      return;
    }

    if (invoiceType !== 'corrective' && simplifiedInvoice && (!simplifiedServiceName.trim() || getCombinedItemsError())) {
      showSnackbar(getCombinedItemsError() || 'Wpisz własną nazwę pozycji zbiorczej.', 'error');
      return;
    }

    if (invoiceType === 'proforma' && (!Number.isFinite(proformaPercent) || proformaPercent <= 0 || proformaPercent > 100)) {
      showSnackbar('Wysokość proformy musi być większa od 0% i nie może przekraczać 100%.', 'error');
      return;
    }

    if (invoiceType === 'advance' && (!Number.isFinite(advancePercent) || advancePercent <= 0 || advancePercent > 100)) {
      showSnackbar('Zaliczka musi być większa od 0% i nie może przekraczać 100%.', 'error');
      return;
    }

    try {
      setLoading(true);

      const normalizedInvoiceNumber = invoiceNumber.trim();

      if (!invoiceNumberIsAuto) {
        const { data: existingInvoiceNumber, error: existingInvoiceNumberError } = await supabase
          .from('invoices')
          .select('id')
          .eq('my_company_id', selectedCompanyId)
          .eq('invoice_number', normalizedInvoiceNumber)
          .maybeSingle();

        if (existingInvoiceNumberError) {
          throw existingInvoiceNumberError;
        }

        if (existingInvoiceNumber) {
          showSnackbar('Ten numer faktury jest już użyty dla wybranej działalności.', 'error');
          setLoading(false);
          return;
        }
      }

      const selectedOrg = buyerIsPrivatePerson
        ? null
        : selectedBuyerOrganization;

      if (!buyerIsPrivatePerson && !selectedOrg && !nextAdvanceContext) {
        throw new Error('Nie udało się odczytać wybranego nabywcy. Wybierz go ponownie.');
      }
      if (!buyerIsPrivatePerson && selectedOrg && (!selectedOrg.name.trim() || !selectedOrg.street?.trim()
        || !selectedOrg.postal_code?.trim() || !selectedOrg.city?.trim())) {
        throw new Error('Uzupełnij pełną nazwę i adres nabywcy: ulicę, kod pocztowy oraz miejscowość.');
      }

      const selectedCompany = myCompanies.find((c) => c.id === selectedCompanyId);
      if (!selectedCompany) throw new Error('Company not found');

      const issuer = await getCurrentInvoiceIssuer();

      const footerNote = buildInvoiceFooterText();

      const website = selectedCompany.website?.trim() || null;

      const sellerStreet = [
        selectedCompany.street,
        selectedCompany.building_number,
        selectedCompany.apartment_number ? `/${selectedCompany.apartment_number}` : '',
      ]
        .filter(Boolean)
        .join(' ')
        .trim();

      const missingSellerFields: string[] = [];

      if (!selectedCompany.legal_name) missingSellerFields.push('nazwa firmy');
      if (!selectedCompany.nip) missingSellerFields.push('NIP');
      if (!selectedCompany.street) missingSellerFields.push('adres (ulica)');
      if (!selectedCompany.postal_code) missingSellerFields.push('kod pocztowy');
      if (!selectedCompany.city) missingSellerFields.push('miasto');
      if (!selectedCompany.bank_name) missingSellerFields.push('nazwa banku');
      if (!selectedCompany.bank_account) missingSellerFields.push('numer konta bankowego');
      if (!selectedCompany.email) missingSellerFields.push('email');
      if (!selectedCompany.phone) missingSellerFields.push('telefon');

      if (missingSellerFields.length > 0) {
        showSnackbar(
          `Uzupełnij dane firmy wystawiającej: ${missingSellerFields.join(', ')}. Przejdź do Ustawienia > Moje firmy.`,
          'error',
        );
        setLoading(false);
        return;
      }

      if (!buyerIsPrivatePerson && !(nextAdvanceContext?.source.buyer_nip || selectedOrg?.nip)) {
        showSnackbar(
          'Nabywca nie ma uzupełnionego NIP. Uzupełnij dane kontrahenta albo zaznacz fakturę dla osoby prywatnej.',
          'error',
        );
        setLoading(false);
        return;
      }

      const orderItems = isPartyDataCorrection ? [] : getItemsForInvoice();
      const documentItems =
        invoiceType === 'advance' ? getAdvancePaymentItems(orderItems)
          : invoiceType === 'proforma' ? getAdvancePaymentItems(orderItems, proformaPercent) : orderItems;
      const orderTotals = calculateTotalsFor(orderItems);
      const documentTotals = calculateTotalsFor(documentItems);

      if (advanceFrom) {
        const freshContext = await getNextAdvanceContext(advanceFrom);
        if (documentTotals.totalGross <= 0 || documentTotals.totalGross > freshContext.remainingGross + 0.001) {
          setNextAdvanceContext((current) => current ? { ...current, reservedGross: freshContext.reservedGross, remainingGross: freshContext.remainingGross } : current);
          throw new Error(`Kwota nowej zaliczki przekracza dostępne saldo zamówienia: ${freshContext.remainingGross.toFixed(2)} ${currencyLabel}. Wcześniejsze zaliczki i ich szkice są już uwzględnione.`);
        }
        if (JSON.stringify(freshContext.orderItems) !== JSON.stringify(nextAdvanceContext?.orderItems)) {
          setAdvancePrefillError('Zamówienie źródłowe zmieniło się. Odśwież formularz przed przygotowaniem kolejnej zaliczki.');
          throw new Error('Zamówienie źródłowe zmieniło się. Odśwież formularz przed przygotowaniem kolejnej zaliczki.');
        }
        setNextAdvanceContext(freshContext);
      }

      const invoiceEventId = isPartyDataCorrection ? originalInvoice?.event_id || null
        : settlementGroup?.primary_event_id || selectedEventId || null;

      const invoiceData = {
        buyer_is_private_person: buyerIsPrivatePerson,
        invoice_number: normalizedInvoiceNumber,
        auto_number: invoiceNumberIsAuto,
        invoice_type: invoiceType,
        is_proforma: invoiceType === 'proforma',
        status: !isPartyDataCorrection && isPaid ? 'paid' : invoiceType === 'proforma' ? 'proforma' : 'draft',
        paid_at: !isPartyDataCorrection && isPaid ? paidDate : null,
        payment_status: isPartyDataCorrection ? 'not_applicable' : isPaid ? 'paid' : 'unpaid',
        paid_amount: !isPartyDataCorrection && isPaid ? documentTotals.totalGross : 0,
        payment_due_date: isPartyDataCorrection ? null : isPaid ? paidDate : calculatePaymentDueDate(),
        currency_code: currencyCode,
        order_total_net: invoiceType === 'advance' ? orderTotals.totalNet : null,
        order_total_vat: invoiceType === 'advance' ? orderTotals.totalVat : null,
        order_total_gross: invoiceType === 'advance' ? orderTotals.totalGross : null,
        footer_note: footerNote,
        signature_name: issuer.signatureName,
        website,
        issue_date: issueDate,
        sale_date: saleDate,
        event_id: invoiceEventId,
        organization_id: buyerIsPrivatePerson ? null : isPartyDataCorrection
          ? correctedBuyer.source === 'organization' ? correctedBuyer.organizationId : null : selectedOrgId,
        billing_arrangement: selectedEventId ? billingArrangement : 'direct',
        ...invoiceRecipientPayload(recipientDraft),
        service_recipient_contact_id: selectedEventId && recipientDraft.mode === 'organization'
          && recipientDraft.organizationId === serviceRecipientOrganizationId ? serviceRecipientContactId || null : null,

        buyer_name: buyerIsPrivatePerson
          ? `${privateBuyer.firstName} ${privateBuyer.lastName}`.trim()
          : selectedOrg!.name,

        buyer_nip: buyerIsPrivatePerson ? null : selectedOrg!.nip,

        buyer_street: buyerIsPrivatePerson ? privateBuyer.street : selectedOrg?.street || '',

        buyer_postal_code: buyerIsPrivatePerson
          ? privateBuyer.postalCode
          : selectedOrg?.postal_code || '',

        buyer_city: buyerIsPrivatePerson ? privateBuyer.city : selectedOrg?.city || '',
        buyer_country: isPartyDataCorrection ? correctedBuyer.countryCode : sourceBuyer?.buyer_country || selectedOrg?.country || 'PL',
        buyer_email: buyerIsPrivatePerson ? privateBuyer.email || null : selectedOrg?.email || null,
        buyer_phone: buyerIsPrivatePerson ? privateBuyer.phone || null : selectedOrg?.phone || null,

        buyer_contact_id: buyerIsPrivatePerson ? selectedIndividualId || null : null,
        my_company_id: selectedCompanyId,
        seller_name: selectedCompany.legal_name,
        seller_nip: selectedCompany.nip,
        seller_street: sellerStreet,
        seller_postal_code: selectedCompany.postal_code,
        seller_city: selectedCompany.city,
        seller_email: selectedCompany.email,
        seller_phone: selectedCompany.phone,
        seller_country: 'Polska',
        payment_method: isPartyDataCorrection ? null : paymentMethod,
        bank_name: selectedCompany.bank_name || '',
        bank_account: selectedCompany.bank_account || '',
        bank_swift_code: selectedCompany.bank_swift_code || null,
        issue_place: selectedCompany.city,
        company_logo_url: selectedCompany.logo_url || null,
        created_by: issuer.employeeId,
        ...(nextAdvanceContext ? {
          related_invoice_id: nextAdvanceContext.source.id,
          buyer_name: nextAdvanceContext.source.buyer_name,
          buyer_email: nextAdvanceContext.source.buyer_email,
          buyer_phone: nextAdvanceContext.source.buyer_phone,
          buyer_contact_person: nextAdvanceContext.source.buyer_contact_person,
        } : {}),
        ...(invoiceType === 'corrective'
          ? {
              related_invoice_id: relatedInvoiceId || null,
              correction_kind: correctionKind,
              correction_reason: correctionReason,
              correction_type: correctionType,
              correction_scope: correctionScope,
              corrected_invoice_number: correctedInvoiceNumber,
              corrected_invoice_issue_date: correctedInvoiceIssueDate || null,
              corrected_invoice_ksef_number: correctedInvoiceKsefNumber || null,
              corrected_invoice_was_in_ksef: correctedInvoiceWasInKsef,
            }
          : {}),
      };

      const itemsToInsert = documentItems.map((item) => {
        if (invoiceType === 'corrective') {
          const vatRate = Number(item.vat_rate ?? 0);
          const beforeQuantity = Number(item.before_quantity ?? 0);
          const beforePriceNet = Number(item.before_price_net ?? 0);
          const afterQuantity = Number(item.quantity ?? beforeQuantity);
          const afterPriceNet = Number(item.price_net ?? beforePriceNet);

          return {
            position_number: item.position_number,
            name: item.name,
            unit: item.unit,
            vat_rate: vatRate,
            vat_code: item.vat_code,
            vat_exemption_reason: item.vat_exemption_reason?.trim() || null,
            before_quantity: beforeQuantity,
            before_price_net: beforePriceNet,
            after_quantity: afterQuantity,
            after_price_net: afterPriceNet,
          };
        }

        const { valueNet, vatAmount, valueGross } = calculateItemValues(item);

        return {
          position_number: item.position_number,
          name: item.name,
          unit: item.unit,
          quantity: item.quantity,
          price_net: item.price_net,
          vat_rate: item.vat_rate,
          vat_code: item.vat_code,
          vat_exemption_reason: item.vat_exemption_reason?.trim() || null,
          value_net: valueNet,
          vat_amount: vatAmount,
          value_gross: valueGross,
        };
      });

      const orderItemsToInsert =
        invoiceType === 'advance'
          ? orderItems.map((item) => {
          const { valueNet, vatAmount, valueGross } = calculateItemValues(item);
          return {
            position_number: item.position_number,
            name: item.name,
            unit: item.unit,
            quantity: item.quantity,
            price_net: item.price_net,
            vat_rate: item.vat_rate,
            vat_code: item.vat_code,
            vat_exemption_reason: item.vat_exemption_reason?.trim() || null,
            value_net: valueNet,
            vat_amount: vatAmount,
            value_gross: valueGross,
          };
            })
          : [];

      const { data: invoiceId, error: createError } = await supabase.rpc(
        'create_invoice_atomic',
        {
          p_invoice: invoiceData,
          p_items: itemsToInsert,
          p_order_items: orderItemsToInsert,
        },
      );
      if (createError || !invoiceId) {
        throw createError || new Error('Nie udało się utworzyć dokumentu');
      }

      if (!isPartyDataCorrection && invoiceEventId && settlementGroup) {
        const { error: settlementLinkError } = await supabase.rpc(
          'link_invoice_to_event_settlement',
          {
            p_invoice_id: invoiceId,
            p_source_event_id: invoiceEventId,
          },
        );
        if (settlementLinkError) {
          console.error('Error linking invoice to settlement group:', settlementLinkError);
          showSnackbar(
            'Faktura powstała, ale nie udało się przypisać jej do wszystkich eventów grupy',
            'warning',
          );
        }
      }

      // Faktura za wypożyczenie dołącza się do wypożyczenia (Rental → Rozliczenie → Faktury).
      let rentalNumber = '';
      let rentalLinkFailure: string | null = null;
      if (rentalLinkActive) {
        try {
          rentalNumber = (await linkIssuedRentalInvoice(supabase, selectedRentalId, String(invoiceId), rentalKind)).rental_number;
        } catch (rentalLinkError) {
          console.error('Error linking invoice to rental:', rentalLinkError);
          rentalLinkFailure = rentalErrorMessage(rentalLinkError, 'Nie udało się dołączyć faktury do wypożyczenia.');
        }
      }

      if (rentalLinkFailure) {
        showSnackbar(`Faktura została utworzona, ale nie dołączyła się do wypożyczenia: ${rentalLinkFailure} Dołącz ją w rozliczeniu wypożyczenia.`, 'warning');
      } else {
        showSnackbar(rentalNumber ? `Faktura została utworzona i dołączona do wypożyczenia ${rentalNumber}` : 'Faktura została utworzona', 'success');
      }
      router.push(`/crm/invoices/${invoiceId}`);
    } catch (err: any) {
      console.error('Error creating invoice:', err);

      let msg = 'Błąd podczas tworzenia faktury';

      if (err?.code === '23502') {
        const col = err.message?.match(/column "(.+?)"/)?.[1] || '';

        const fieldMap: Record<string, string> = {
          seller_street: 'adres sprzedawcy',
          seller_city: 'miasto sprzedawcy',
          seller_postal_code: 'kod pocztowy sprzedawcy',
          seller_nip: 'NIP sprzedawcy',
          seller_name: 'nazwa sprzedawcy',
          seller_email: 'email sprzedawcy',
          seller_phone: 'telefon sprzedawcy',
          buyer_nip: 'NIP nabywcy',
          buyer_name: 'nazwa nabywcy',
          buyer_street: 'adres nabywcy',
          buyer_city: 'miasto nabywcy',
          invoice_number: 'numer faktury',
          bank_name: 'nazwa banku sprzedawcy',
          bank_account: 'numer konta bankowego sprzedawcy',
        };

        const fieldName = fieldMap[col] || col;
        msg = `Brakuje wymaganego pola: ${fieldName}. Uzupełnij dane i spróbuj ponownie.`;
      } else if (err?.code === '23505') {
        msg = 'Faktura o tym numerze już istnieje dla tej działalności. Wybierz inny numer.';
      } else if (err?.message) {
        msg = err.message;
      }

      showSnackbar(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!includeDefaultFooterNote) return;
    if (invoiceNote.trim()) return;
  
    const selectedCompany = myCompanies.find((c) => c.id === selectedCompanyId);
  
    if (selectedCompany?.invoice_footer_text) {
      setInvoiceNote(selectedCompany.invoice_footer_text);
    }
  }, [selectedCompanyId, myCompanies, includeDefaultFooterNote]);

  const totals = calculateTotals();
  const advanceTotals =
    invoiceType === 'advance'
      ? calculateTotalsFor(getAdvancePaymentItems(getItemsForInvoice()))
      : invoiceType === 'proforma' ? calculateTotalsFor(getAdvancePaymentItems(getItemsForInvoice(), proformaPercent)) : null;
  const filteredIndividualContacts = individualContacts.filter((contact) => {
    const search = individualSearch.toLowerCase().trim();

    const name =
      contact.full_name || `${contact.first_name || ''} ${contact.last_name || ''}`.trim();

    const searchable = [name, contact.email, contact.phone, contact.city]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return searchable.includes(search);
  });

  if (financeAccessLoading || employeeLoading) {
    return <div className="p-6 text-sm text-[#e5e4e2]/60">Sprawdzanie uprawnień do wystawienia faktury…</div>;
  }
  if (financeAccessError || !financeAccess?.canIssueInvoices) {
    return <div role="alert" className="p-6 text-sm text-[#e5e4e2]/70">{financeAccessError || 'Brak uprawnień do wystawienia faktury.'}</div>;
  }

  return (
    <div className="min-h-screen bg-[#0a0d1a] p-6">
      <div className="w-full">
        <button
          onClick={() => router.back()}
          className="mb-6 flex items-center gap-2 text-[#e5e4e2]/60 hover:text-[#d3bb73]"
        >
          <ArrowLeft className="h-5 w-5" />
          Powrót
        </button>

        <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-8">
          <h1 className="mb-8 text-2xl font-light text-[#e5e4e2]">{advanceFrom ? 'Kolejna faktura zaliczkowa' : { vat: 'Wystaw fakturę VAT', proforma: 'Wystaw proformę', advance: 'Wystaw fakturę zaliczkową', corrective: 'Wystaw fakturę korygującą' }[invoiceType]}</h1>
          {advanceFrom && (
            <div className="mb-6 rounded-lg bg-[#d3bb73]/5 p-4 text-sm text-[#e5e4e2]/70">
              {advancePrefillLoading ? <p>Wczytywanie zamówienia i wcześniejszych zaliczek…</p>
                : advancePrefillError ? <p role="alert" className="text-amber-200">{advancePrefillError}</p>
                : nextAdvanceContext && <>
                  <p>Kolejna zaliczka do zamówienia z faktury <span className="text-[#e5e4e2]">{nextAdvanceContext.source.invoice_number}</span>.</p>
                  <p className="mt-1">Wcześniejsze zaliczki i szkice: {nextAdvanceContext.reservedGross.toFixed(2)} {currencyLabel} · Pozostało: <span className="text-[#d3bb73]">{nextAdvanceContext.remainingGross.toFixed(2)} {currencyLabel}</span></p>
                  <p className="mt-1 text-xs">Wpisz procent tej zaliczki. Dane zamówienia i nabywcy są zachowane; potwierdzenie płatności dotyczy wyłącznie nowej zaliczki.</p>
                </>}
            </div>
          )}
          {invoiceType !== 'corrective' && (
            <div className="mb-2 rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/5 p-4">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={buyerIsPrivatePerson}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    partyEditRevision.current += 1;
                    partiesPrefilledForEvent.current = selectedEventId || eventId || null;
                    setBuyerOverrideConfirmed(false);
                    setBuyerIsPrivatePerson(checked);

                    setSelectedOrgId('');
                    setSelectedIndividualId('');

                    setPrivateBuyer({
                      firstName: '',
                      lastName: '',
                      street: '',
                      postalCode: '',
                      city: '',
                      email: '',
                      phone: '',
                    });
                  }}
                  disabled={Boolean(advanceFrom || (selectedEventId && billingArrangement !== 'direct'))}
                  className="mt-1 h-4 w-4 rounded border-[#d3bb73]/20 text-[#d3bb73]"
                />

                <div>
                  <div className="text-sm font-medium text-[#e5e4e2]">
                    Faktura dla osoby prywatnej
                  </div>

                  <div className="mt-1 text-xs text-[#e5e4e2]/60">
                    Użyj, gdy nabywca jest osobą indywidualną bez NIP.
                  </div>
                </div>
              </label>
            </div>
          )}

          <div className="space-y-6">
            <div className="mb-6 rounded-lg border border-[#d3bb73]/30 bg-[#d3bb73]/5 p-4">
              <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                Firma wystawiająca fakturę *
              </label>
              <select
                value={selectedCompanyId}
                onChange={(e) => {
                  setSelectedCompanyId(e.target.value);
                  setEventCompanyMessage(null);
                }}
                disabled={eventCompanyLoading || Boolean(advanceFrom || (invoiceType === 'corrective' && relatedInvoiceId))}
                className="w-full rounded-lg border border-[#d3bb73]/30 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="">Wybierz firmę...</option>
                {myCompanies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name} - NIP: {company.nip}
                    {company.is_default && ' (domyślna)'}
                  </option>
                ))}
              </select>
              {eventCompanyLoading ? (
                <p className="mt-2 text-xs text-[#e5e4e2]/60">Wczytywanie działalności przypisanej do eventu…</p>
              ) : eventCompanyMessage ? (
                <p role="alert" className="mt-2 text-xs text-amber-200">{eventCompanyMessage}</p>
              ) : !advanceFrom && invoiceType !== 'corrective' && linkedEvent?.my_company_id && selectedCompanyId === linkedEvent.my_company_id ? (
                <p className="mt-2 text-xs text-[#e5e4e2]/60">Działalność przypisana do eventu: {linkedEvent.name}.</p>
              ) : null}
              {!eventCompanyLoading && linkedEvent && selectedCompanyId && invoiceType !== 'corrective'
                && selectedCompanyId !== linkedEvent.my_company_id && (
                <p className="mt-2 text-xs text-[#d3bb73]">
                  {invoiceType === 'proforma'
                    ? 'Pro forma nie zmieni firmy eventu. Zdecyduje wystawiona na jej podstawie faktura.'
                    : <>Po wystawieniu faktury firma eventu zostanie zmieniona na {myCompanies.find((company) => company.id === selectedCompanyId)?.name}. Sam zapis szkicu nie zmienia przypisania.</>}
                </p>
              )}
              {invoiceType === 'corrective' && relatedInvoiceId && (
                <div className="mt-2 text-xs text-orange-400">
                  Firma wystawiajaca zostala pobrana z faktury korygowanej
                </div>
              )}
              {selectedCompanyId && !(invoiceType === 'corrective' && relatedInvoiceId) && (
                <div className="mt-2 text-xs text-[#e5e4e2]/60">
                  {myCompanies.find((c) => c.id === selectedCompanyId)?.legal_name}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-6">
              <div>
                <label className="mb-2 block text-sm text-[#e5e4e2]/60">Typ faktury *</label>
                <select
                  value={invoiceType}
                  onChange={(e) => setInvoiceType(e.target.value as any)}
                  disabled={Boolean(advanceFrom || (urlType === 'corrective' && urlRelated))}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="vat">Faktura VAT</option>
                  <option value="proforma">Proforma</option>
                  <option value="advance">Zaliczkowa</option>
                  <option value="corrective">Korygująca</option>
                </select>
              </div>

              <div>
                <InvoiceNumberInput
                  invoiceType={invoiceType}
                  value={invoiceNumber}
                  onChange={setInvoiceNumber}
                  onAutoModeChange={setInvoiceNumberIsAuto}
                  myCompanyId={selectedCompanyId}
                />
              </div>
            </div>

            {invoiceType === 'corrective' && (
              <div className="rounded-lg border border-orange-500/20 bg-orange-500/5 p-4">
                <h3 className="mb-3 text-sm font-medium text-orange-400">
                  Dane faktury korygowanej
                </h3>

                <div className="mb-4">
                  <label className="mb-2 block text-sm text-[#e5e4e2]/60">
                    Wybierz fakture do korekty *
                  </label>
                  <select
                    value={relatedInvoiceId}
                    onChange={(e) => handleSelectOriginalInvoice(e.target.value)}
                    disabled={!!urlRelated && urlRelatedLoaded}
                    className="w-full rounded-lg border border-orange-500/30 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2] focus:border-orange-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="">Wybierz fakture...</option>
                    {availableInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoice_number} - {inv.buyer_name} (
                        {Number(inv.total_gross).toFixed(2)} zl) -{' '}
                        {inv.invoice_type === 'advance'
                          ? 'Zaliczkowa'
                          : inv.invoice_type === 'vat'
                            ? 'VAT'
                            : inv.invoice_type}
                      </option>
                    ))}
                  </select>
                </div>

                {correctedInvoiceNumber && (
                  <div className="mb-4 rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-3">
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <span className="text-[#e5e4e2]/40">Nr faktury korygowanej:</span>
                        <span className="ml-2 text-[#e5e4e2]">{correctedInvoiceNumber}</span>
                      </div>
                      <div>
                        <span className="text-[#e5e4e2]/40">Data wystawienia:</span>
                        <span className="ml-2 text-[#e5e4e2]">
                          {correctedInvoiceIssueDate
                            ? new Date(correctedInvoiceIssueDate).toLocaleDateString('pl-PL')
                            : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#e5e4e2]/40">Nr KSeF:</span>
                        <span className="ml-2 text-[#e5e4e2]">
                          {correctedInvoiceKsefNumber || 'Nie wyslano do KSeF'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#e5e4e2]/40">W KSeF:</span>
                        <span
                          className={`ml-2 ${correctedInvoiceWasInKsef ? 'text-green-400' : 'text-[#e5e4e2]/60'}`}
                        >
                          {correctedInvoiceWasInKsef ? 'Tak' : 'Nie'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="mb-4">
                  <label className="mb-2 block text-sm text-[#e5e4e2]/60" htmlFor="invoice-correction-kind">Co chcesz skorygować?</label>
                  <select id="invoice-correction-kind" value={correctionKind}
                    onChange={(event) => handleCorrectionKindChange(event.target.value as 'amount' | 'party_data')}
                    className="w-full rounded-lg border border-[#d3bb73]/15 bg-black/20 px-4 py-3 text-[#e5e4e2]">
                    <option value="amount">Pozycje lub kwoty faktury</option>
                    <option value="party_data">Dane nabywcy / odbiorcy — bez zmiany kwot</option>
                  </select>
                  {isPartyDataCorrection && <p className="mt-2 text-xs leading-5 text-[#e5e4e2]/65">Popraw nazwę i adres tego samego podatnika lub dane odbiorcy. Nie zerujemy faktury pierwotnej i nie tworzymy nowej należności.</p>}
                </div>

                {!isPartyDataCorrection && <div className="mb-4">
                  <label className="mb-2 block text-sm text-[#e5e4e2]/60">Zakres korekty *</label>
                  <div className="flex gap-4">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="radio"
                        name="correctionScope"
                        value="full"
                        checked={correctionScope === 'full'}
                        onChange={() => setCorrectionScope('full')}
                        className="text-orange-500"
                      />
                      <span className="text-sm text-[#e5e4e2]">Calosc faktury</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="radio"
                        name="correctionScope"
                        value="partial"
                        checked={correctionScope === 'partial'}
                        onChange={() => setCorrectionScope('partial')}
                        className="text-orange-500"
                      />
                      <span className="text-sm text-[#e5e4e2]">Czesc faktury</span>
                    </label>
                  </div>
                </div>}

                <div>
                  {!isPartyDataCorrection && <>
                  <label className="mb-2 block text-sm text-[#e5e4e2]/60">
                    Skutek korekty w ewidencji VAT *
                  </label>
                  <select
                    value={correctionType}
                    onChange={(e) => setCorrectionType(Number(e.target.value) as 1 | 2 | 3)}
                    className="mb-4 w-full rounded-lg border border-orange-500/30 bg-[#0a0d1a] px-4 py-3 text-sm text-[#e5e4e2] focus:border-orange-500 focus:outline-none"
                  >
                    <option value={1}>Korekta skutkująca w dacie ujęcia faktury pierwotnej</option>
                    <option value={2}>Korekta skutkująca w dacie wystawienia faktury korygującej</option>
                    <option value={3}>Inna data lub różne daty dla pozycji korekty</option>
                  </select>
                  </>}

                  <label className="mb-2 block text-sm text-[#e5e4e2]/60">
                    Przyczyna korekty *
                  </label>
                  <textarea
                    value={correctionReason}
                    onChange={(e) => setCorrectionReason(e.target.value)}
                    placeholder="np. Zmiana ceny uslugi, Blad w ilosci, Rabat potransakcyjny..."
                    rows={2}
                    className="w-full rounded-lg border border-orange-500/30 bg-[#0a0d1a] px-4 py-3 text-sm text-[#e5e4e2] placeholder-[#e5e4e2]/30 focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-6">
              {selectedEventId && linkedEvent && !advanceFrom && invoiceType !== 'corrective' && (
                <InvoiceBillingContext
                  eventName={linkedEvent.name}
                  eventDate={linkedEvent.event_date}
                  serviceRecipientName={
                    organizations.find((organization) =>
                      organization.id === serviceRecipientOrganizationId)?.name || null
                  }
                  arrangement={billingArrangement}
                  jstBuyerName={eventJstLink && billingArrangement === 'direct' ? eventJstLink.buyer.name : null}
                  payerName={
                    organizations.find((organization) => organization.id === selectedOrgId)?.name ||
                    null
                  }
                  onArrangementChange={handleBillingArrangementChange}
                />
              )}
              {selectedEventId && settlementGroup && settlementGroup.events.length > 1 && (
                <div className="rounded-xl border border-sky-400/20 bg-sky-400/5 p-4">
                  <div className="flex items-start gap-3">
                    <div className="rounded-lg bg-sky-400/10 p-2">
                      <Link2 className="h-4 w-4 text-sky-300" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#e5e4e2]">
                        Faktura wspólna: {settlementGroup.name}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-[#e5e4e2]/50">
                        Dokument zostanie automatycznie pokazany i rozliczony w poniższych
                        eventach. Operacyjnie pozostają one osobnymi realizacjami.
                      </p>
                      <div className="mt-3 grid gap-2 md:grid-cols-2">
                        {settlementGroup.events.map((groupEvent) => (
                          <div
                            key={groupEvent.id}
                            className="rounded-lg border border-sky-400/10 bg-[#0a0d1a] px-3 py-2"
                          >
                            <p className="truncate text-xs text-[#e5e4e2]/80">
                              {groupEvent.name}
                            </p>
                            <p className="mt-1 flex items-center gap-1 text-[11px] text-[#e5e4e2]/35">
                              <CalendarDays className="h-3 w-3" />
                              {groupEvent.event_date
                                ? new Date(groupEvent.event_date).toLocaleDateString('pl-PL')
                                : 'Termin nieustalony'}
                              {groupEvent.id === settlementGroup.primary_event_id &&
                                ' · event główny'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
              {nextAdvanceContext ? (
                <div className="rounded-lg bg-white/[0.03] px-4 py-3 text-sm">
                  <p className="text-[#e5e4e2]">{nextAdvanceContext.source.buyer_name}</p>
                  <p className="mt-1 text-[#e5e4e2]/50">{nextAdvanceContext.source.buyer_nip ? `NIP: ${nextAdvanceContext.source.buyer_nip} · ` : ''}{nextAdvanceContext.source.buyer_street}, {nextAdvanceContext.source.buyer_postal_code} {nextAdvanceContext.source.buyer_city}</p>
                  {linkedEvent && <p className="mt-1 text-[#e5e4e2]/50">Event: {linkedEvent.name}</p>}
                </div>
              ) : isPartyDataCorrection && originalInvoice ? (
                <InvoiceBuyerCorrectionEditor value={correctedBuyer} onChange={handleCorrectedBuyerChange}
                  originalNip={originalInvoice.buyer_nip || ''} organizations={organizations} disabled={loading}
                  organizationsLoading={organizationsLoading} organizationsError={organizationsError}
                  onRetryOrganizations={() => { void fetchBusinessClients(); }} />
              ) : invoiceType === 'corrective' && relatedInvoiceId ? (
                <div>
                  <label className="mb-2 block text-sm text-[#e5e4e2]/60">Nabywca *</label>
                  <div className="rounded-lg border border-orange-500/20 bg-[#0a0d1a]/50 px-4 py-3 text-[#e5e4e2]">
                    {selectedBuyerOrganization?.name ||
                      'Nabywca z faktury korygowanej'}
                    <p className="mt-1 text-xs text-[#e5e4e2]/60">{[selectedBuyerOrganization?.street, [selectedBuyerOrganization?.postal_code, selectedBuyerOrganization?.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</p>
                    {selectedBuyerOrganization?.nip && <p className="mt-1 text-xs text-[#e5e4e2]/60">NIP: {selectedBuyerOrganization.nip}</p>}
                  </div>
                  <p className="mt-2 text-xs text-[#e5e4e2]/55">W korekcie kwot dane stron pozostają takie jak na fakturze pierwotnej. Aby poprawić nazwę lub adres, wybierz powyżej korektę danych.</p>
                </div>
              ) : buyerIsPrivatePerson ? (
                <div className="rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/5 p-4">
                  <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                    Osoba prywatna
                  </label>

                  <div className="mb-4">
                    <div className="relative mb-4">
                      <input
                        type="text"
                        value={individualSearch}
                        onChange={(e) => setIndividualSearch(e.target.value)}
                        placeholder="Szukaj osoby po imieniu, nazwisku, emailu, telefonie lub mieście..."
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2] placeholder-[#e5e4e2]/30"
                      />

                      {individualSearch.trim() && (
                        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 max-h-72 overflow-y-auto rounded-xl border border-[#d3bb73]/20 bg-[#111827] shadow-2xl backdrop-blur">
                          {filteredIndividualContacts.length > 0 ? (
                            filteredIndividualContacts.slice(0, 20).map((contact) => {
                              const name =
                                contact.full_name ||
                                `${contact.first_name || ''} ${contact.last_name || ''}`.trim();

                              const isSelected = selectedIndividualId === contact.id;

                              return (
                                <button
                                  key={contact.id}
                                  type="button"
                                  onClick={() => {
                                    handleSelectIndividual(contact.id);
                                    setIndividualSearch(name || '');
                                  }}
                                  className={`block w-full border-b border-[#d3bb73]/10 px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-[#d3bb73]/10 ${
                                    isSelected ? 'bg-[#d3bb73]/10' : ''
                                  }`}
                                >
                                  <div className="text-sm font-medium text-[#e5e4e2]">
                                    {name || 'Bez nazwy'}
                                  </div>

                                  <div className="mt-1 text-xs text-[#e5e4e2]/50">
                                    {[contact.email, contact.phone, contact.city]
                                      .filter(Boolean)
                                      .join(' · ') || 'Brak danych kontaktowych'}
                                  </div>
                                </button>
                              );
                            })
                          ) : (
                            <div className="px-4 py-3 text-sm text-[#e5e4e2]/50">Brak wyników</div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <input
                      type="text"
                      value={privateBuyer.firstName}
                      onChange={(e) =>
                        setPrivateBuyer((prev) => ({ ...prev, firstName: e.target.value }))
                      }
                      placeholder="Imię *"
                      className="rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                    />

                    <input
                      type="text"
                      value={privateBuyer.lastName}
                      onChange={(e) =>
                        setPrivateBuyer((prev) => ({ ...prev, lastName: e.target.value }))
                      }
                      placeholder="Nazwisko *"
                      className="rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                    />

                    <input
                      type="text"
                      value={privateBuyer.street}
                      onChange={(e) =>
                        setPrivateBuyer((prev) => ({ ...prev, street: e.target.value }))
                      }
                      placeholder="Ulica i numer *"
                      className="col-span-2 rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                    />

                    <input
                      type="text"
                      value={privateBuyer.postalCode}
                      onChange={(e) =>
                        setPrivateBuyer((prev) => ({ ...prev, postalCode: e.target.value }))
                      }
                      placeholder="Kod pocztowy *"
                      className="rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                    />

                    <input
                      type="text"
                      value={privateBuyer.city}
                      onChange={(e) =>
                        setPrivateBuyer((prev) => ({ ...prev, city: e.target.value }))
                      }
                      placeholder="Miasto *"
                      className="rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                    />
                  </div>
                </div>
              ) : (
                <BuyerSearchInput
                  contacts={organizations}
                  selectedContactId={selectedOrgId}
                  onContactSelect={handleBuyerSelect}
                  onAddNew={() => setShowAddBuyerModal(true)}
                />
              )}
              {selectedBuyerLink && selectedBuyerLink.unitOrganizationId === selectedOrgId && !buyerIsPrivatePerson && (
                <div className="rounded-xl bg-sky-400/10 p-4 text-sm text-[#e5e4e2]">
                  <p>
                    Faktury za <strong>{selectedBuyerOrganization?.name || 'tę organizację'}</strong> wystawiamy na{' '}
                    <strong>{selectedBuyerLink.buyer.name}</strong>
                    {selectedBuyerLink.role === 8 ? ' (JST) — ta jednostka będzie odbiorcą.' : ' — ta organizacja będzie odbiorcą.'}
                  </p>
                  <button type="button" onClick={applySelectedBuyerLink}
                    className="mt-3 rounded-lg bg-sky-400/15 px-3 py-2 text-xs text-sky-100 hover:bg-sky-400/25">
                    Ustaw {selectedBuyerLink.buyer.alias || selectedBuyerLink.buyer.name} jako nabywcę
                  </button>
                </div>
              )}
              <InvoiceRecipientEditor value={recipientDraft} onChange={handleRecipientChange}
                autoLoadOrganization={!advanceFrom && invoiceType !== 'corrective'}
                disabled={loading || (invoiceType === 'corrective' && !isPartyDataCorrection && Boolean(relatedInvoiceId))} />
              {recipientPrefillError && <p role="alert" className="text-sm text-[#d3bb73]">{recipientPrefillError}</p>}
              {buyerPreviewName && <div className="grid gap-3 sm:grid-cols-2" aria-label="Dane stron na przygotowywanej fakturze">
                <section className="rounded-xl bg-black/15 p-4 text-sm">
                  <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-[#d3bb73]">Nabywca na fakturze i w KSeF</h3>
                  <p className="font-medium text-[#e5e4e2]">{buyerPreviewName}</p>
                  <p className="mt-1 text-[#e5e4e2]/65">{buyerPreviewAddress || 'Brak adresu'}</p>
                  {!buyerIsPrivatePerson && <p className="mt-1 text-[#e5e4e2]/65">NIP: {selectedBuyerOrganization?.nip || 'nie podano'}</p>}
                  {recipientDraft.mode !== 'same_as_buyer' && recipientDraft.data.role === 8 && <p className="mt-1 text-[#d3bb73]">JST — w KSeF z oznaczeniem jednostki samorządu</p>}
                </section>
                <section className="rounded-xl bg-black/15 p-4 text-sm">
                  <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-[#d3bb73]">Odbiorca na fakturze i w KSeF</h3>
                  <p className="font-medium text-[#e5e4e2]">{recipientDraft.mode === 'same_as_buyer' ? buyerPreviewName : recipientDraft.data.name || 'Uzupełnij odbiorcę'}</p>
                  <p className="mt-1 text-[#e5e4e2]/65">{recipientDraft.mode === 'same_as_buyer' ? buyerPreviewAddress
                    : [recipientDraft.data.street, [recipientDraft.data.postalCode, recipientDraft.data.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || 'Brak adresu'}</p>
                  {recipientDraft.mode === 'same_as_buyer' ? <p className="mt-2 text-xs text-[#e5e4e2]/55">Ten sam podmiot — bez osobnego odbiorcy w XML.</p> : <>
                    {recipientDraft.data.nip && <p className="mt-1 text-[#e5e4e2]/65">NIP: {recipientDraft.data.nip}</p>}
                    {recipientDraft.data.role === 8 && <p className="mt-1 text-[#d3bb73]">Jednostka podrzędna JST (rola 8)</p>}
                    {recipientDraft.data.internalId && <p className="mt-1 text-[#d3bb73]">IDWew KSeF: {recipientDraft.data.internalId}</p>}
                  </>}
                </section>
              </div>}
              {isPartyDataCorrection && originalInvoice && originalRecipientDraft && <>
                <InvoicePartyCorrectionComparison
                  beforeBuyer={buyerCorrectionDraftFromInvoice(originalInvoice)} afterBuyer={correctedBuyer}
                  beforeRecipient={originalRecipientDraft.mode === 'same_as_buyer' ? null : originalRecipientDraft.data}
                  afterRecipient={recipientDraft.mode === 'same_as_buyer' ? null : recipientDraft.data} />
                <label className="flex items-start gap-3 rounded-xl bg-[#d3bb73]/10 p-4 text-sm text-[#e5e4e2]">
                  <input type="checkbox" checked={partyDataConfirmed} onChange={(event) => setPartyDataConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-[#d3bb73]" />
                  Sprawdziłem dane przed i po korekcie. Nabywca pozostaje tym samym podatnikiem, a kwoty faktury pierwotnej nie ulegają zmianie.
                </label>
              </>}
              {buyerDiffersFromEvent && <div className="rounded-xl bg-[#d3bb73]/10 p-4 text-sm text-[#e5e4e2]">
                <p>Nabywca zapisany w rozliczeniu eventu: <strong>{organizations.find((organization) => organization.id === expectedEventBuyerId)?.name || 'inna organizacja niż wybrana powyżej'}</strong>.</p>
                <label className="mt-3 flex items-start gap-3">
                  <input type="checkbox" checked={buyerOverrideConfirmed} onChange={(event) => setBuyerOverrideConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-[#d3bb73]" />
                  Potwierdzam, że na tej fakturze nabywcą ma być wybrana powyżej osoba lub organizacja. Odbiorca nie zastępuje nabywcy.
                </label>
              </div>}
              {!eventId && !advanceFrom && invoiceType !== 'corrective' && (
                <div className="rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/5 p-4">
                  <p id="invoice-link-target" className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                    Powiąż fakturę z
                  </p>
                  <div role="radiogroup" aria-labelledby="invoice-link-target" className="mb-3 inline-flex rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] p-1">
                    {([['event', 'Event'], ['rental', 'Wypożyczenie']] as const)
                      .filter(([target]) => !ownEventOnly || target === 'event')
                      .map(([target, label]) => (
                      <button key={target} type="button" role="radio" aria-checked={linkTarget === target}
                        onClick={() => void handleLinkTargetChange(target)}
                        className={`rounded-md px-4 py-1.5 text-sm transition-colors ${linkTarget === target ? 'bg-[#d3bb73] text-[#1c1f33]' : 'text-[#e5e4e2]/70 hover:text-[#e5e4e2]'}`}>
                        {label}
                      </button>
                    ))}
                  </div>

                  {linkTarget === 'event' ? (
                    !buyerIsPrivatePerson && selectedOrgId ? (
                      <>
                        <select
                          value={selectedEventId}
                          onChange={(e) => void handleEventChange(e.target.value)}
                          aria-label="Powiązany event"
                          className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                        >
                          <option value="">Brak powiązanego eventu</option>

                          {organizationEvents.map((event) => (
                            <option key={event.id} value={event.id}>
                              {event.name}
                              {event.event_date
                                ? ` - ${new Date(event.event_date).toLocaleDateString('pl-PL')}`
                                : ''}
                            </option>
                          ))}
                        </select>

                        <div className="mt-2 text-xs text-[#e5e4e2]/50">
                          Jeśli wybierzesz event, PDF faktury zapisze się również w plikach tego
                          eventu.
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-[#e5e4e2]/50">
                        {buyerIsPrivatePerson
                          ? 'Faktury dla osoby prywatnej nie wiążemy z eventem. Możesz powiązać ją z wypożyczeniem.'
                          : 'Wybierz organizację nabywcy, aby zobaczyć jej eventy.'}
                      </p>
                    )
                  ) : (
                    <div className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                        <select
                          value={selectedRentalId}
                          onChange={(e) => void applyRental(e.target.value, rentalKind, 'all')}
                          aria-label="Wypożyczenie"
                          className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                        >
                          <option value="">Wybierz wypożyczenie…</option>
                          {selectedRentalId && !rentalOptions.some((option) => option.id === selectedRentalId) && (
                            <option value={selectedRentalId}>
                              {rentalPrefill ? `${rentalPrefill.rental.number} · ${rentalPrefill.rental.client_name}` : 'Wybrane wypożyczenie'}
                            </option>
                          )}
                          {rentalOptions.map((option) => (
                            <option key={option.id} value={option.id}>{rentalOptionLabel(option)}</option>
                          ))}
                        </select>
                        <select
                          value={rentalKind}
                          onChange={(e) => {
                            const kind = e.target.value as RentalInvoice['kind'];
                            if (selectedRentalId) void applyRental(selectedRentalId, kind, 'items');
                            else setRentalKind(kind);
                          }}
                          aria-label="Rodzaj faktury wypożyczenia"
                          className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                        >
                          {(Object.keys(RENTAL_INVOICE_KIND_LABELS) as RentalInvoice['kind'][]).map((kind) => (
                            <option key={kind} value={kind}>{RENTAL_INVOICE_KIND_LABELS[kind]}</option>
                          ))}
                        </select>
                      </div>
                      {rentalLoading && <p className="text-xs text-[#e5e4e2]/60">Wczytywanie danych wypożyczenia…</p>}
                      {rentalError && <p role="alert" className="text-xs text-amber-200">{rentalError}</p>}
                      {rentalOptionsError && <p role="alert" className="text-xs text-amber-200">{rentalOptionsError}</p>}
                      {!rentalLoading && rentalPrefill && rentalPrefill.rental.id === selectedRentalId ? (
                        <div className="space-y-1 text-xs">
                          <p className="text-[#e5e4e2]/60">
                            Klient, działalność, data sprzedaży i pozycje pochodzą z wypożyczenia {rentalPrefill.rental.number}. Po wystawieniu
                            faktura sama dołączy się do wypożyczenia (Rozliczenie → Faktury).
                          </p>
                          {rentalPrefill.warnings.map((warning) => (
                            <p key={warning} role="status" className="text-amber-200">{warning}</p>
                          ))}
                        </div>
                      ) : !selectedRentalId && !rentalLoading ? (
                        <p className="text-xs text-[#e5e4e2]/50">
                          Wybierz wypożyczenie — klient, działalność, data sprzedaży i pozycje uzupełnią się automatycznie.
                          {(selectedOrgId || selectedIndividualId) ? ' Na początku listy — wypożyczenia wybranego nabywcy.' : ''}
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-6">
              <div>
                <label className="mb-2 block text-sm text-[#e5e4e2]/60">Data wystawienia *</label>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm text-[#e5e4e2]/60">Data sprzedaży *</label>
                <input
                  type="date"
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  disabled={isPartyDataCorrection}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                />
              </div>

              {!isPartyDataCorrection && <>
              <div>
                <label className="mb-2 block text-sm text-[#e5e4e2]/60">Sposób płatności *</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                >
                  <option value="Przelew">Przelew</option>
                  <option value="Gotówka">Gotówka</option>
                  <option value="Karta">Karta</option>
                  <option value="BLIK">BLIK</option>
                </select>
              </div>

              <div className="rounded-lg border border-green-500/20 bg-green-500/5 p-4">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={isPaid}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setIsPaid(checked);

                      if (checked && !paidDate) {
                        setPaidDate(issueDate || new Date().toISOString().split('T')[0]);
                      }
                    }}
                    className="mt-1 h-4 w-4 rounded border-green-500/30 text-green-500"
                  />

                  <div className="flex-1">
                    <div className="text-sm font-medium text-[#e5e4e2]">Faktura opłacona</div>
                    <div className="mt-1 text-xs text-[#e5e4e2]/60">
                      Po zaznaczeniu status faktury zostanie ustawiony jako opłacona, a do zapłaty
                      będzie 0 {currencyLabel}.
                    </div>
                  </div>
                </label>

                {isPaid && (
                  <div className="mt-4">
                    <label className="mb-2 block text-sm text-[#e5e4e2]/60">Data opłacenia *</label>
                    <input
                      type="date"
                      value={paidDate}
                      onChange={(e) => setPaidDate(e.target.value)}
                      className="w-full rounded-lg border border-green-500/30 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                    />
                  </div>
                )}
              </div>

              {!isCashPayment ? (
                <>
                  <div>
                    <label className="mb-2 block text-sm text-[#e5e4e2]/60">
                      Termin płatności (dni od wystawienia) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={paymentDays}
                      onChange={(e) => setPaymentDays(e.target.value)}
                      aria-invalid={!calculatePaymentDueDate()}
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-[#e5e4e2]"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm text-[#e5e4e2]/60">Data płatności</label>
                    <input
                      type="text"
                      value={calculatePaymentDueDate() ? calculatePaymentDueDate().split('-').reverse().join('.') : 'Podaj poprawną liczbę dni i datę wystawienia'}
                      disabled
                      className="w-full rounded-lg border border-[#d3bb73]/10 bg-[#0a0d1a]/50 px-4 py-3 text-[#e5e4e2]/60"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="mb-2 block text-sm text-[#e5e4e2]/60">Status płatności</label>
                  <div className="rounded-lg border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-400">
                    Zapłacono w dniu wystawienia ({paymentMethod})
                  </div>
                </div>
              )}
              </>}
            </div>

            {invoiceType !== 'corrective' && (
              <div className="rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/5 p-4">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={includeDefaultFooterNote}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setIncludeDefaultFooterNote(checked);

                      const selectedCompany = myCompanies.find((c) => c.id === selectedCompanyId);

                      if (checked && selectedCompany?.invoice_footer_text && !invoiceNote.trim()) {
                        setInvoiceNote(selectedCompany.invoice_footer_text);
                      }

                      if (!checked) {
                        setInvoiceNote('');
                      }
                    }}
                    className="mt-1 h-4 w-4 rounded border-[#d3bb73]/20 text-[#d3bb73]"
                  />

                  <div className="flex-1">
                    <div className="text-sm font-medium text-[#e5e4e2]">
                      Dodaj adnotacje do faktury
                    </div>

                    <div className="mt-1 text-xs text-[#e5e4e2]/60">
                      Treść zostanie zapisana na fakturze, pokazana w PDF i może zostać przekazana
                      do KSeF.
                    </div>
                  </div>
                </label>

                {includeDefaultFooterNote && (
                  <div className="mt-4">
                    <label className="mb-2 block text-sm text-[#e5e4e2]/60">
                      Adnotacje / nota płatnicza
                    </label>

                    <textarea
                      value={invoiceNote}
                      onChange={(e) => setInvoiceNote(e.target.value)}
                      rows={4}
                      placeholder="Np. Niniejsza faktura jest wezwaniem do zapłaty..."
                      className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-3 text-sm text-[#e5e4e2] placeholder-[#e5e4e2]/30 focus:border-[#d3bb73] focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}

            {invoiceType === 'proforma' && <div className="rounded-lg bg-[#d3bb73]/5 p-4">
              <div className="grid items-center gap-4 sm:grid-cols-[180px_1fr]">
                <label className="block text-sm text-[#e5e4e2]">Wysokość proformy (%)
                  <input type="number" min="0.01" max="100" step="0.01" value={Number.isFinite(proformaPercent) ? proformaPercent : ''} onChange={event => setProformaPercent(event.target.valueAsNumber)} className="mt-2 w-full rounded-lg border border-white/10 bg-[#0a0d1a] px-4 py-3" />
                </label>
                <p className="text-sm text-[#e5e4e2]/65">Procent pełnej wartości pozycji poniżej, pobranych z eventu lub dodanych ręcznie. Np. 50% automatycznie przelicza kwoty netto, VAT i brutto proformy.</p>
              </div>
            </div>}

            {invoiceType === 'advance' && (
              <div className="rounded-lg border border-blue-500/25 bg-blue-500/10 p-4">
                <div className="grid gap-4 md:grid-cols-[220px_1fr] md:items-end">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-[#e5e4e2]">
                    {advanceFrom ? 'Procent tej zaliczki *' : 'Wysokość zaliczki *'}
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0.01"
                        max="100"
                        step="0.01"
                        value={advancePercent}
                        onChange={(e) => setAdvancePercent(Number(e.target.value))}
                        className="w-full rounded-lg border border-blue-400/30 bg-[#0a0d1a] px-4 py-3 pr-10 text-[#e5e4e2]"
                      />
                      <span className="absolute right-4 top-3 text-[#e5e4e2]/50">%</span>
                    </div>
                  </div>
                  <div className="text-sm text-[#e5e4e2]/65">
                    Pozycje poniżej opisują pełne zamówienie. Na fakturze zaliczkowej kwoty
                    zostaną proporcjonalnie ograniczone do wskazanego procentu, a pełna wartość
                    zamówienia pozostanie zapisana osobno dla KSeF i faktury końcowej.
                  </div>
                </div>
              </div>
            )}

            {!isPartyDataCorrection && <div className="border-t border-[#d3bb73]/10 pt-6">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-lg font-medium text-[#e5e4e2]">
                  {invoiceType === 'corrective' ? 'Pozycje korekty' : advanceFrom ? 'Pełne zamówienie' : 'Pozycje faktury'}
                </h3>
              </div>

              {invoiceType !== 'corrective' && !advanceFrom && linkTarget === 'rental' && (
                <div className="mb-4 space-y-2 rounded-lg bg-[#d3bb73]/5 p-4">
                  {rentalPrefill && rentalPrefill.rental.id === selectedRentalId ? (
                    <>
                      <p className="text-sm font-medium text-[#e5e4e2]">
                        Pozycje z wypożyczenia {rentalPrefill.rental.number} — {RENTAL_INVOICE_KIND_LABELS[rentalPrefill.kind].toLowerCase()}
                      </p>
                      <p className="text-xs text-[#e5e4e2]/70">
                        Kwota z wypożyczenia: {rentalPrefill.totals.net.toFixed(2)} {currencyLabel} netto · {rentalPrefill.totals.gross.toFixed(2)} {currencyLabel} brutto. Ręczne zmiany pozycji zmienią kwotę faktury.
                      </p>
                      {rentalPrefill.notes.map((note) => (
                        <p key={note} className="text-xs text-[#e5e4e2]/60">{note}</p>
                      ))}
                      <button type="button" onClick={() => void applyRental(selectedRentalId, rentalKind, 'items')} disabled={rentalLoading}
                        className="text-xs text-[#d3bb73] hover:underline disabled:opacity-50">
                        Wczytaj ponownie pozycje z wypożyczenia
                      </button>
                    </>
                  ) : (
                    <p className="text-xs text-[#e5e4e2]/60">
                      {rentalLoading ? 'Wczytywanie pozycji wypożyczenia…' : 'Wybierz wypożyczenie w polu „Powiąż fakturę z” — pozycje uzupełnią się automatycznie.'}
                    </p>
                  )}
                </div>
              )}
              {invoiceType !== 'corrective' && !advanceFrom && linkTarget !== 'rental' && (
                <div className="mb-4 space-y-3 rounded-lg bg-[#d3bb73]/5 p-4">
                  <label className="block text-sm font-medium text-[#e5e4e2]" htmlFor="invoice-item-source">Podstawa pozycji i kwot zamówienia</label>
                  <select
                    id="invoice-item-source"
                    value={selectedItemSource}
                    disabled={itemSourcesLoading}
                    onChange={(event) => selectItemSource(event.target.value as 'calculation' | 'offer' | 'manual')}
                    className="w-full rounded-lg border border-[#d3bb73]/10 bg-[#0a0d1a] px-3 py-2 text-sm text-[#e5e4e2] disabled:opacity-50"
                  >
                    {(['calculation', 'offer'] as const).map((sourceId) => {
                      const source = itemSources.find((candidate) => candidate.id === sourceId);
                      return source ? (
                        <option key={sourceId} value={sourceId}>
                          {source.label} — {source.net.toFixed(2)} netto / {source.gross.toFixed(2)} {currencyCode} brutto{preferredItemSource === sourceId ? ' · źródło eventu' : ''}
                        </option>
                      ) : (
                        <option key={sourceId} value={sourceId} disabled>
                          {sourceId === 'calculation' ? 'Kalkulacja' : 'Oferta'} — {itemSourcesLoading ? 'wczytywanie…' : !selectedEventId ? 'najpierw wybierz event' : 'brak dostępnego zaakceptowanego źródła'}
                        </option>
                      );
                    })}
                    <option value="manual">Pozycje i kwoty wprowadzone ręcznie</option>
                  </select>
                  <p className="text-xs leading-relaxed text-[#e5e4e2]/60">
                    Domyślnie korzystamy ze źródła finansowego eventu po rabatach. Wybór innego źródła zastępuje bieżące pozycje i kwoty — ich podsumowanie widzisz przy każdej opcji. Nie zmienia to ustawień eventu.
                  </p>
                  {selectedItemSource !== 'manual' && preferredItemSource && selectedItemSource !== preferredItemSource && (
                    <p role="status" className="text-xs text-amber-200">Wybrano inne źródło niż finansowe źródło eventu. Sprawdź kwotę zamówienia przed wystawieniem.</p>
                  )}
                  {selectedItemSource === 'manual' && <p className="text-xs text-[#e5e4e2]/60">Zachowano bieżące pozycje do edycji. Ich kwoty nie są automatycznie zastępowane danymi z katalogu.</p>}
                </div>
              )}
              {invoiceType !== 'corrective' && advanceFrom && (
                <div className="mb-4 rounded-lg bg-[#d3bb73]/5 p-4 text-sm text-[#e5e4e2]/75">
                  Pozycje i ich nazwy są dziedziczone z zapisanego zamówienia poprzedniej zaliczki. Własna pozycja zbiorcza pozostaje jedną pozycją — nie zastępujemy jej listą z kalkulacji. Ustaw tylko kwotę nowej zaliczki.
                </div>
              )}
              {invoiceType !== 'corrective' && acceptedPricing && (
                <div className="mb-4 rounded-lg bg-emerald-400/5 p-3 text-xs leading-relaxed text-emerald-100/85">
                  <p className="font-medium">Źródło cen: {acceptedPricing.label} — po rabatach.</p>
                  <p>Uzgodniona kwota: {acceptedPricing.net.toFixed(2)} zł netto · {acceptedPricing.gross.toFixed(2)} zł brutto{acceptedPricing.discount > 0 ? ` · rabat całej oferty: ${acceptedPricing.discount.toFixed(2)} zł netto` : ''}.</p>
                  {acceptedPricing.notice && <p className="mt-1">{acceptedPricing.notice}</p>}
                  <p className="mt-1 text-[#e5e4e2]/55">Rabat jest już uwzględniony w cenach pozycji — nie odejmuj go ponownie. Ręczne zmiany pozycji zmienią kwotę faktury.</p>
                </div>
              )}
              {invoiceType !== 'corrective' && pricingPrefillError && (
                <p role="alert" className="mb-4 rounded-lg bg-amber-300/5 p-3 text-xs leading-relaxed text-amber-100">{pricingPrefillError}</p>
              )}

              {invoiceType === 'corrective' && items.length > 0 && (
                <div className="mb-4 rounded-lg border border-orange-500/20 bg-orange-500/5 p-3 text-sm text-orange-300">
                  Edytuj kolumnę &bdquo;Po korekcie&rdquo; aby zmienić wartości. Kolumna
                  &bdquo;Przed&rdquo; jest tylko do odczytu. Róznica zostanie obliczona
                  automatycznie.
                </div>
              )}

              {invoiceType !== 'corrective' && !advanceFrom && (
                <div className="mb-4 space-y-3 rounded-lg bg-[#d3bb73]/5 p-4">
                  <p className="text-sm font-medium text-[#e5e4e2]">Pozycje widoczne na fakturze</p>
                  <div className="flex flex-wrap gap-4 text-sm text-[#e5e4e2]">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input type="radio" name="invoice-item-presentation" checked={!simplifiedInvoice}
                        onChange={() => setSimplifiedInvoice(false)} className="accent-[#d3bb73]" />
                      Pozycje szczegółowe
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input type="radio" name="invoice-item-presentation" checked={simplifiedInvoice}
                        onChange={() => setSimplifiedInvoice(true)} className="accent-[#d3bb73]" />
                      Własna pozycja zbiorcza
                    </label>
                  </div>
                  <p className="text-xs text-[#e5e4e2]/60">Wybrany układ i wpisane przez Ciebie nazwy zostaną zapisane z zamówieniem. Faktura końcowa odziedziczy je z zaliczki.</p>
                  {simplifiedInvoice && (
                    <div>
                      <label className="mb-2 block text-xs text-[#e5e4e2]/60" htmlFor="invoice-combined-name">Własna nazwa pozycji na fakturze *</label>
                      <input id="invoice-combined-name" type="text" value={simplifiedServiceName}
                        onChange={(event) => setSimplifiedServiceName(event.target.value)}
                        placeholder="Np. Obsługa techniczna konferencji zgodnie z zamówieniem"
                        className="w-full rounded-lg border border-[#d3bb73]/10 bg-[#0a0d1a] px-4 py-2 text-sm text-[#e5e4e2]" />
                      <p className="mt-2 text-xs text-[#e5e4e2]/60">Ta nazwa zastąpi nazwy źródłowe, także gdy źródło zawiera tylko jedną pozycję. Kwoty pochodzą z pozycji poniżej.</p>
                      {getCombinedItemsError() && <p role="alert" className="mt-2 text-xs text-amber-200">{getCombinedItemsError()}</p>}
                    </div>
                  )}
                </div>
              )}

              <details open={!simplifiedInvoice || invoiceType === 'corrective'}>
                <summary className="mb-3 cursor-pointer text-sm text-[#d3bb73]">
                  {simplifiedInvoice && invoiceType !== 'corrective' ? 'Podstawa kwoty — pozycje źródłowe, niewidoczne osobno na fakturze' : 'Pozycje i kwoty do sprawdzenia'}
                </summary>
              <fieldset disabled={Boolean(advanceFrom)} className="space-y-4 disabled:opacity-75">
                {invoiceType === 'corrective'
                  ? items.map((item, index) => {
                      const vatRate = Number(item.vat_rate ?? 0);

                      const beforeQty = Number(item.before_quantity ?? 0);
                      const beforePrice = Number(item.before_price_net ?? 0);
                      const beforeNet = Number(item.before_value_net ?? beforeQty * beforePrice);
                      const beforeVat = Number(
                        item.before_vat_amount ?? Math.round(beforeNet * vatRate) / 100,
                      );
                      const beforeGross = Number(item.before_value_gross ?? beforeNet + beforeVat);
                      const beforeGrossPrice = grossFromNet(beforePrice, vatRate);

                      const afterQty = Number(item.quantity ?? beforeQty);
                      const afterPrice = Number(item.price_net ?? beforePrice);
                      const afterNet = Number((afterQty * afterPrice).toFixed(2));
                      const afterVat = Number((Math.round(afterNet * vatRate) / 100).toFixed(2));
                      const afterGross = Number((afterNet + afterVat).toFixed(2));
                      const afterGrossPrice = grossFromNet(afterPrice, vatRate);

                      const deltaNetto = Number((afterNet - beforeNet).toFixed(2));
                      const deltaVat = Number((afterVat - beforeVat).toFixed(2));
                      const deltaGross = Number((afterGross - beforeGross).toFixed(2));

                      return (
                        <div
                          key={index}
                          className="rounded-lg border border-orange-500/15 bg-[#0a0d1a] p-4"
                        >
                          <div className="mb-3 flex items-center justify-between">
                            <div className="text-sm font-medium text-[#e5e4e2]">
                              {item.position_number}. {item.name}
                            </div>

                            <span className="rounded bg-[#1c1f33] px-2 py-0.5 text-xs text-[#e5e4e2]/50">
                              VAT {vatRate}%
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-4">
                            <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33]/50 p-3">
                              <div className="mb-2 text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/40">
                                Przed korektą
                              </div>

                              <div className="space-y-2">
                                <div>
                                  <span className="text-xs text-[#e5e4e2]/40">Ilość:</span>
                                  <span className="ml-2 text-sm text-[#e5e4e2]/70">
                                    {beforeQty} {item.unit}
                                  </span>
                                </div>

                                <div>
                                  <span className="text-xs text-[#e5e4e2]/40">Cena netto:</span>
                                  <span className="ml-2 text-sm text-[#e5e4e2]/70">
                                    {beforePrice.toFixed(2)} zł
                                  </span>
                                </div>

                                <div>
                                  <span className="text-xs text-[#e5e4e2]/40">Cena brutto:</span>
                                  <span className="ml-2 text-sm text-[#e5e4e2]/70">
                                    {beforeGrossPrice.toFixed(2)} zł
                                  </span>
                                </div>

                                <div className="border-t border-[#d3bb73]/10 pt-2">
                                  <span className="text-xs text-[#e5e4e2]/40">Wartość netto:</span>
                                  <span className="ml-2 text-sm text-[#e5e4e2]/70">
                                    {beforeNet.toFixed(2)} zł
                                  </span>
                                </div>

                                <div>
                                  <span className="text-xs text-[#e5e4e2]/40">Wartość brutto:</span>
                                  <span className="ml-2 text-sm text-[#e5e4e2]/70">
                                    {beforeGross.toFixed(2)} zł
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="rounded-lg border border-orange-500/20 bg-orange-500/5 p-3">
                              <div className="mb-2 text-xs font-medium uppercase tracking-wider text-orange-400">
                                Po korekcie
                              </div>

                              <div className="space-y-2">
                                <div>
                                  <label className="mb-0.5 block text-xs text-[#e5e4e2]/40">
                                    Ilość
                                  </label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={afterQty}
                                    onChange={(e) =>
                                      updateItem(
                                        index,
                                        'quantity',
                                        Number(e.target.value.replace(',', '.')),
                                      )
                                    }
                                    className="w-full rounded border border-orange-500/30 bg-[#1c1f33] px-2 py-1.5 text-sm text-[#e5e4e2] focus:border-orange-500 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="mb-0.5 block text-xs text-[#e5e4e2]/40">
                                    Cena netto
                                  </label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={afterPrice}
                                    onChange={(e) =>
                                      updateItem(
                                        index,
                                        'price_net',
                                        Number(e.target.value.replace(',', '.')),
                                      )
                                    }
                                    className="w-full rounded border border-orange-500/30 bg-[#1c1f33] px-2 py-1.5 text-sm text-[#e5e4e2] focus:border-orange-500 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="mb-0.5 block text-xs text-[#e5e4e2]/40">
                                    Cena brutto
                                  </label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={afterGrossPrice}
                                    onChange={(e) => {
                                      const gross = Number(e.target.value.replace(',', '.'));
                                      updateItem(index, 'price_net', netFromGross(gross, vatRate));
                                    }}
                                    className="w-full rounded border border-orange-500/30 bg-[#1c1f33] px-2 py-1.5 text-sm text-[#e5e4e2] focus:border-orange-500 focus:outline-none"
                                  />
                                </div>

                                <div className="border-t border-orange-500/10 pt-2">
                                  <span className="text-xs text-[#e5e4e2]/40">Wartość netto:</span>
                                  <span className="ml-2 text-sm text-[#e5e4e2]/70">
                                    {afterNet.toFixed(2)} zł
                                  </span>
                                </div>

                                <div>
                                  <span className="text-xs text-[#e5e4e2]/40">Wartość brutto:</span>
                                  <span className="ml-2 text-sm text-[#e5e4e2]/70">
                                    {afterGross.toFixed(2)} zł
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    updateItem(index, 'quantity', beforeQty);
                                    updateItem(index, 'price_net', 0);
                                  }}
                                  className="mt-2 w-full rounded border border-red-500/30 px-2 py-1.5 text-xs text-red-400 transition hover:bg-red-500/10"
                                >
                                  Skoryguj pozycję do zera
                                </button>
                              </div>
                            </div>

                            <div className="rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/5 p-3">
                              <div className="mb-2 text-xs font-medium uppercase tracking-wider text-[#d3bb73]">
                                Różnica / korekta
                              </div>

                              <div className="space-y-2">
                                <div>
                                  <span className="text-xs text-[#e5e4e2]/40">Netto:</span>
                                  <span
                                    className={`ml-2 text-sm font-medium ${
                                      deltaNetto < 0
                                        ? 'text-red-400'
                                        : deltaNetto > 0
                                          ? 'text-green-400'
                                          : 'text-[#e5e4e2]/70'
                                    }`}
                                  >
                                    {deltaNetto.toFixed(2)} zł
                                  </span>
                                </div>

                                <div>
                                  <span className="text-xs text-[#e5e4e2]/40">VAT:</span>
                                  <span
                                    className={`ml-2 text-sm ${
                                      deltaVat < 0
                                        ? 'text-red-400'
                                        : deltaVat > 0
                                          ? 'text-green-400'
                                          : 'text-[#e5e4e2]/70'
                                    }`}
                                  >
                                    {deltaVat.toFixed(2)} zł
                                  </span>
                                </div>

                                <div className="border-t border-[#d3bb73]/10 pt-2">
                                  <span className="text-xs text-[#e5e4e2]/40">Brutto:</span>
                                  <span
                                    className={`ml-2 text-sm font-medium ${
                                      deltaGross < 0
                                        ? 'text-red-400'
                                        : deltaGross > 0
                                          ? 'text-green-400'
                                          : 'text-[#e5e4e2]/70'
                                    }`}
                                  >
                                    {deltaGross.toFixed(2)} zł
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  : (
                    // Pozycje jak natywna lista (Mac — `InvoiceItemsTable`): nagłówek kolumn raz, wiersze z numerem i naprzemiennym tłem,
                    // wartość brutto w ostatniej kolumnie, „Dodaj pozycję” pod ostatnim wierszem — nowa pozycja pojawia się tuż nad nim.
                    <div className="overflow-x-auto rounded-lg border border-[#d3bb73]/15">
                      <div className="min-w-[860px]">
                        <div className={`${INVOICE_ITEM_GRID} border-b border-[#d3bb73]/15 bg-[#1c1f33] px-3 py-2 text-xs text-[#e5e4e2]/50`}>
                          <span className="text-right">#</span>
                          <span>Nazwa *</span>
                          <span>J.m.</span>
                          <span className="text-right">Ilość *</span>
                          <span className="text-right">Cena netto *</span>
                          <span className="text-right">Cena brutto *</span>
                          <span>Stawka VAT</span>
                          <span className="text-right">Wartość brutto</span>
                          <span className="sr-only">Usuń</span>
                        </div>
                        {items.length === 0 && (
                          <p className="px-3 py-4 text-sm text-[#e5e4e2]/50">Brak pozycji — dodaj pierwszą pozycję faktury.</p>
                        )}
                        {items.map((item, index) => {
                          const { valueNet, vatAmount, valueGross } = calculateItemValues(item);
                          const vatRate = Number(item.vat_rate ?? 0);
                          const priceGross = grossFromNet(Number(item.price_net ?? 0), vatRate);
                          const cell = 'w-full rounded border border-[#d3bb73]/20 bg-[#1c1f33] px-2 py-1.5 text-sm text-[#e5e4e2]';

                          return (
                            <div key={index} className={`border-b border-[#d3bb73]/10 px-3 py-2 ${index % 2 ? 'bg-[#1c1f33]/40' : 'bg-[#0a0d1a]'}`}>
                              <div className={`${INVOICE_ITEM_GRID} items-center`}>
                                <span className="text-right text-xs tabular-nums text-[#e5e4e2]/45">{index + 1}.</span>
                                <input
                                  type="text"
                                  aria-label={`Nazwa pozycji ${index + 1}`}
                                  value={item.name}
                                  onChange={(e) => updateItem(index, 'name', e.target.value)}
                                  className={cell}
                                />
                                <select
                                  aria-label={`Jednostka pozycji ${index + 1}`}
                                  value={item.unit}
                                  onChange={(e) => updateItem(index, 'unit', e.target.value)}
                                  className={cell}
                                >
                                  <option value="szt.">szt.</option>
                                  <option value="godz.">godz.</option>
                                  <option value="usł.">usł.</option>
                                  <option value="m">m</option>
                                  <option value="m2">m2</option>
                                  <option value="kg">kg</option>
                                  {!['szt.', 'godz.', 'usł.', 'm', 'm2', 'kg'].includes(item.unit) && (
                                    <option value={item.unit}>{item.unit}</option>
                                  )}
                                </select>
                                <input
                                  type="number"
                                  step="0.01"
                                  aria-label={`Ilość pozycji ${index + 1}`}
                                  value={item.quantity}
                                  onChange={(e) => updateItem(index, 'quantity', parseFloat(e.target.value))}
                                  className={`${cell} text-right`}
                                />
                                <input
                                  type="number"
                                  step="0.01"
                                  aria-label={`Cena netto pozycji ${index + 1}`}
                                  value={item.price_net}
                                  onChange={(e) => updateItem(index, 'price_net', parseFloat(e.target.value))}
                                  className={`${cell} text-right`}
                                />
                                <input
                                  type="number"
                                  step="0.01"
                                  aria-label={`Cena brutto pozycji ${index + 1}`}
                                  value={priceGross}
                                  onChange={(e) => {
                                    const gross = Number(e.target.value.replace(',', '.'));
                                    updateItem(index, 'price_net', netFromGross(gross, vatRate));
                                  }}
                                  className={`${cell} text-right`}
                                />
                                <select
                                  aria-label={`Stawka VAT pozycji ${index + 1}`}
                                  value={item.vat_code}
                                  onChange={(e) => {
                                    const newVatCode = e.target.value as InvoiceItem['vat_code'];
                                    const newVatRate = ['23', '8', '5', '0'].includes(newVatCode)
                                      ? Number(newVatCode)
                                      : 0;
                                    const currentGross = grossFromNet(
                                      Number(item.price_net ?? 0),
                                      vatRate,
                                    );

                                    updateItem(index, 'vat_code', newVatCode);
                                    updateItem(index, 'vat_rate', newVatRate);
                                    updateItem(
                                      index,
                                      'price_net',
                                      netFromGross(currentGross, newVatRate),
                                    );
                                  }}
                                  className={cell}
                                >
                                  <option value="23">23%</option>
                                  <option value="8">8%</option>
                                  <option value="5">5%</option>
                                  <option value="0" disabled>0% — wybierz właściwy rodzaj</option>
                                  <option value="0 KR">0% — sprzedaż krajowa</option>
                                  <option value="0 WDT">0% — WDT</option>
                                  <option value="0 EX">0% — eksport</option>
                                  <option value="zw">zw. — zwolniona</option>
                                  <option value="np" disabled>np. — wybierz właściwy rodzaj</option>
                                  <option value="np I">np I — poza terytorium kraju</option>
                                  <option value="np II">np II — art. 100 ust. 1 pkt 4 VAT</option>
                                  <option value="oo">oo — odwrotne obciążenie</option>
                                </select>
                                <span className="text-right text-sm font-medium tabular-nums text-[#d3bb73]">
                                  {valueGross.toFixed(2)} {currencyLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeItem(index)}
                                  aria-label={`Usuń pozycję ${index + 1}`}
                                  title="Usuń pozycję"
                                  className="rounded p-1 text-red-400 hover:bg-red-500/10"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                              <div className={`${INVOICE_ITEM_GRID} mt-1`}>
                                <span />
                                <span className="col-span-8 text-xs tabular-nums text-[#e5e4e2]/45">
                                  Netto {valueNet.toFixed(2)} {currencyLabel} · VAT {vatAmount.toFixed(2)} {currencyLabel}
                                </span>
                              </div>
                              {item.vat_code === 'zw' && (
                                <div className={`${INVOICE_ITEM_GRID} mt-2`}>
                                  <span />
                                  <input
                                    type="text"
                                    aria-label={`Podstawa prawna zwolnienia z VAT pozycji ${index + 1}`}
                                    value={item.vat_exemption_reason || ''}
                                    onChange={(e) => updateItem(index, 'vat_exemption_reason', e.target.value)}
                                    placeholder="Podstawa prawna zwolnienia z VAT * — np. art. 43 ust. 1 pkt … ustawy o VAT"
                                    className={`${cell} col-span-8`}
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                        <div className="flex items-center justify-between gap-3 px-3 py-2">
                          {!advanceFrom ? (
                            <button
                              type="button"
                              onClick={addItem}
                              className="flex items-center gap-2 text-sm text-[#d3bb73] hover:text-[#d3bb73]/80"
                            >
                              <Plus className="h-4 w-4" />
                              Dodaj pozycję
                            </button>
                          ) : <span />}
                          <span className="text-xs text-[#e5e4e2]/50">{invoiceItemsLabel(items.length)}</span>
                        </div>
                      </div>
                    </div>
                  )}
              </fieldset>
              </details>
            </div>}

            {isPartyDataCorrection && originalInvoice && <section className="rounded-xl bg-[#d3bb73]/5 p-5 text-sm text-[#e5e4e2]">
              <h3 className="mb-3 font-medium text-[#d3bb73]">Kwoty pozostają bez zmian</h3>
              <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                <thead><tr className="text-xs text-[#e5e4e2]/55"><th className="py-2 font-normal">Rozliczenie</th><th className="px-3 py-2 text-right font-normal">Netto</th><th className="px-3 py-2 text-right font-normal">VAT</th><th className="py-2 text-right font-normal">Brutto</th></tr></thead>
                <tbody>
                  <tr><th className="py-2 font-normal">Faktura pierwotna {originalInvoice.invoice_number}</th>
                    <td className="px-3 py-2 text-right">{Number(originalInvoice.total_net || 0).toFixed(2)} {currencyCode}</td>
                    <td className="px-3 py-2 text-right">{Number(originalInvoice.total_vat || 0).toFixed(2)} {currencyCode}</td>
                    <td className="py-2 text-right">{Number(originalInvoice.total_gross || 0).toFixed(2)} {currencyCode}</td></tr>
                  <tr className="text-[#d3bb73]"><th className="py-2 text-left font-medium">Zmiana kwot wskutek tej korekty</th><td className="px-3 py-2 text-right">0,00 {currencyCode}</td><td className="px-3 py-2 text-right">0,00 {currencyCode}</td><td className="py-2 text-right">0,00 {currencyCode}</td></tr>
                </tbody>
              </table></div>
              <p className="mt-3 text-xs leading-5 text-[#e5e4e2]/60">Kwoty powyżej służą wyłącznie kontroli. Korekta danych nie stanowi nowego żądania zapłaty, zwrotu ani potwierdzenia opłacenia faktury pierwotnej.</p>
            </section>}
            {!isPartyDataCorrection && <div className="border-t border-[#d3bb73]/10 pt-6">
              <div className="rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/5 p-6">
                <h3 className="mb-4 text-lg font-medium text-[#e5e4e2]">
                  {invoiceType === 'corrective' ? 'Kwota korekty' : 'Podsumowanie'}
                </h3>

                {invoiceType === 'corrective' &&
                  (() => {
                    const totalBeforeNet = items.reduce(
                      (sum, i) => sum + Number(i.before_value_net ?? 0),
                      0,
                    );
                    const totalBeforeVat = items.reduce(
                      (sum, i) => sum + Number(i.before_vat_amount ?? 0),
                      0,
                    );
                    const totalBeforeGross = totalBeforeNet + totalBeforeVat;
                    const totalAfterNet = totalBeforeNet + totals.totalNet;
                    const totalAfterVat = totalBeforeVat + totals.totalVat;
                    const totalAfterGross = totalAfterNet + totalAfterVat;

                    return (
                      <div className="space-y-4">
                        <div className="grid grid-cols-3 gap-6 rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33]/30 p-4">
                          <div>
                            <div className="mb-1 text-xs text-[#e5e4e2]/40">
                              Przed korektą - netto
                            </div>
                            <div className="text-lg text-[#e5e4e2]/70">
                              {totalBeforeNet.toFixed(2)} zł
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 text-xs text-[#e5e4e2]/40">
                              Przed korektą - VAT
                            </div>
                            <div className="text-lg text-[#e5e4e2]/70">
                              {totalBeforeVat.toFixed(2)} zł
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 text-xs text-[#e5e4e2]/40">
                              Przed korektą - brutto
                            </div>
                            <div className="text-lg text-[#e5e4e2]/70">
                              {totalBeforeGross.toFixed(2)} zł
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-6">
                          <div>
                            <div className="mb-1 text-sm text-[#e5e4e2]/60">Korekta netto</div>
                            <div
                              className={`text-2xl font-light ${totals.totalNet < 0 ? 'text-red-400' : totals.totalNet > 0 ? 'text-green-400' : 'text-[#e5e4e2]'}`}
                            >
                              {totals.totalNet.toFixed(2)} zł
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 text-sm text-[#e5e4e2]/60">Korekta VAT</div>
                            <div
                              className={`text-2xl font-light ${totals.totalVat < 0 ? 'text-red-400' : totals.totalVat > 0 ? 'text-green-400' : 'text-[#e5e4e2]'}`}
                            >
                              {totals.totalVat.toFixed(2)} zł
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 text-sm text-[#e5e4e2]/60">Korekta brutto</div>
                            <div
                              className={`text-2xl font-medium ${totals.totalGross < 0 ? 'text-red-400' : totals.totalGross > 0 ? 'text-green-400' : 'text-[#d3bb73]'}`}
                            >
                              {totals.totalGross.toFixed(2)} zł
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-6 rounded-lg border border-orange-500/15 bg-orange-500/5 p-4">
                          <div>
                            <div className="mb-1 text-xs text-orange-400">Po korekcie - netto</div>
                            <div className="text-lg font-medium text-[#e5e4e2]">
                              {totalAfterNet.toFixed(2)} zł
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 text-xs text-orange-400">Po korekcie - VAT</div>
                            <div className="text-lg font-medium text-[#e5e4e2]">
                              {totalAfterVat.toFixed(2)} zł
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 text-xs text-orange-400">Po korekcie - brutto</div>
                            <div className="text-lg font-medium text-[#d3bb73]">
                              {totalAfterGross.toFixed(2)} zł
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                {invoiceType !== 'corrective' && (
                  <>
                    {(invoiceType === 'advance' || invoiceType === 'proforma') && advanceTotals && (
                      <div className="mb-4 grid grid-cols-2 gap-4 rounded-lg border border-blue-500/20 bg-blue-500/10 p-4">
                        <div>
                          <div className="text-xs uppercase tracking-wide text-blue-300/70">
                            Pełna wartość zamówienia brutto
                          </div>
                          <div className="mt-1 text-xl text-[#e5e4e2]">
                            {totals.totalGross.toFixed(2)} {currencyLabel}
                          </div>
                        </div>
                        <div>
                          <div className="text-xs uppercase tracking-wide text-blue-300/70">
                            {invoiceType === 'proforma' ? 'Kwota proformy brutto' : 'Kwota tej zaliczki brutto'} ({invoiceType === 'proforma' ? proformaPercent : advancePercent}%)
                          </div>
                          <div className="mt-1 text-xl font-medium text-[#d3bb73]">
                            {advanceTotals.totalGross.toFixed(2)} {currencyLabel}
                          </div>
                        </div>
                      </div>
                    )}
                    {simplifiedInvoice && !getCombinedItemsError() && (
                      <div className="mb-4 rounded-lg bg-[#d3bb73]/5 p-3">
                        <div className="mb-2 text-xs font-medium text-[#d3bb73]">
                          Pozycja, która zostanie zapisana na fakturze:
                        </div>
                        <div className="text-sm text-[#e5e4e2]">
                          1. {simplifiedServiceName || 'Wpisz nazwę pozycji'} —{' '}
                          {(advanceTotals?.totalNet ?? totals.totalNet).toFixed(2)} {currencyLabel} netto
                        </div>
                        <div className="mt-2 text-xs text-[#e5e4e2]/60">
                          {invoiceType === 'advance' ? 'Faktura końcowa odziedziczy tę nazwę i pełną wartość zamówienia; odliczy zaliczki w rozliczeniu.' : 'Nazwy źródłowe nie zostaną dodane jako osobne pozycje faktury.'}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-6">
                      <div>
                        <div className="mb-1 text-sm text-[#e5e4e2]/60">Suma netto</div>
                        <div className="text-2xl font-light text-[#e5e4e2]">
                          {(advanceTotals?.totalNet ?? totals.totalNet).toFixed(2)} {currencyLabel}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 text-sm text-[#e5e4e2]/60">Suma VAT</div>
                        <div className="text-2xl font-light text-[#e5e4e2]">
                          {(advanceTotals?.totalVat ?? totals.totalVat).toFixed(2)} {currencyLabel}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 text-sm text-[#e5e4e2]/60">Suma brutto</div>
                        <div className="text-2xl font-medium text-[#d3bb73]">
                          {(advanceTotals?.totalGross ?? totals.totalGross).toFixed(2)} {currencyLabel}
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {isPaid && (
                  <div className="mt-4 rounded-lg border border-green-500/20 bg-green-500/10 p-3 text-sm text-green-400">
                    Faktura opłacona. Do zapłaty: 0.00 {currencyLabel}
                  </div>
                )}
              </div>
            </div>}

            <div className="flex justify-end gap-4 pt-6">
              <button
                onClick={() => router.back()}
                className="rounded-lg border border-[#d3bb73]/20 px-6 py-3 text-[#e5e4e2] hover:bg-[#d3bb73]/5"
              >
                Anuluj
              </button>
              <button
                onClick={handleSubmit}
                disabled={loading || eventCompanyLoading || (invoiceType === 'corrective' && originalInvoiceLoading) || (invoiceType !== 'corrective' && itemSourcesLoading) || Boolean(advanceFrom && (advancePrefillLoading || advancePrefillError || !nextAdvanceContext))}
                className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-6 py-3 font-medium text-[#1c1f33] hover:bg-[#d3bb73]/90 disabled:opacity-50"
              >
                <Save className="h-5 w-5" />
                {loading ? 'Zapisywanie...' : isPartyDataCorrection ? 'Zapisz korektę danych' : 'Wystaw fakturę'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <AddBuyerModal
        isOpen={showAddBuyerModal}
        onClose={() => setShowAddBuyerModal(false)}
        onSuccess={handleBuyerAdded}
      />
    </div>
  );
}
