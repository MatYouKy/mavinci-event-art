'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/browser';
import {
  FileText,
  Plus,
  Search,
  Filter,
  Download,
  Eye,
  Trash2,
  CheckCircle,
  Clock,
  Send,
  XCircle,
  DollarSign,
  Calendar,
  Building,
  Building2,
  Check,
  MoreVertical,
  Settings,
  RotateCcw,
  FilePlus,
  AlertTriangle,
  RefreshCw,
  Save,
  LayoutGrid,
  Table2,
  ChevronUp,
  ChevronDown,
  WalletCards,
  Banknote,
  Scale,
} from 'lucide-react';
import KsefLocalSalesSyncIssues from '@/components/crm/invoices/KsefLocalSalesSyncIssues';
import KSeFIntegrationPanel from '@/components/crm/KSeFIntegrationPanel';
import CanonicalFinancialDashboard from '@/components/crm/CanonicalFinancialDashboard';
import FinanceCenterPanel from '@/components/crm/invoices/tabs/FinanceCenterPanel';
import FinancialEntriesTab from '@/components/crm/FinancialEntriesTab';
import PermissionGuard from '@/components/crm/PermissionGuard';
import SystemBadge from '@/components/UI/SystemBadge';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import { useInvoiceFinanceAccess } from '@/hooks/useInvoiceFinanceAccess';
import { canFinanceCompany, canManageInvoiceRow } from '@/lib/invoices/financeAccess';
import ResponsiveActionBar from '@/components/crm/ResponsiveActionBar';
import { useDialog } from '@/contexts/DialogContext';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { InvoiceSettingsTab } from '@/components/crm/invoices/tabs/InvoiceSettingsTab';
import {
  AccountingWorkspaceTab,
  WORKSPACE_SECTIONS,
  requestedWorkspaceSection,
  type WorkspaceSection,
} from '@/components/crm/invoices/tabs/AccountingWorkspaceTab';
import FinanceNavTree, { type FinanceNavGroup, type FinanceNavItem } from '@/components/crm/invoices/FinanceNavTree';
import FinalInvoiceWizardModal from '@/components/crm/FinalInvoiceWizardModal';
import CommissionRegisterPanel from '@/components/crm/commissions/CommissionRegisterPanel';
import { loadCanonicalBankPaymentDisplay, formatCanonicalBankPayment, type CanonicalBankPaymentDisplay } from '@/lib/invoices/canonicalBankPaymentDisplay';

type SortKey =
  | 'invoice_number'
  | 'issue_date'
  | 'payment_due_date'
  | 'buyer_name'
  | 'total_net'
  | 'total_gross'
  | 'invoice_type'
  | 'status';

type SortDirection = 'asc' | 'desc';

interface Invoice {
  ksef_status: string | null;
  id: string;
  invoice_number: string;
  invoice_type: 'vat' | 'proforma' | 'advance' | 'corrective' | 'final';
  status: 'draft' | 'proforma' | 'issued' | 'sent' | 'paid' | 'overdue' | 'cancelled';
  payment_status: 'unpaid' | 'partially_paid' | 'paid' | 'overdue' | 'refund_due' | 'partially_refunded' | 'refunded' | 'not_applicable' | null;
  correction_kind?: 'amount' | 'party_data' | null;
  issue_date: string;
  sale_date: string;
  payment_due_date: string | null;
  paid_date: string | null;
  buyer_name: string;
  buyer_nip: string | null;
  total_net: number;
  total_vat: number;
  total_gross: number;
  pdf_url: string | null;
  event_id: string | null;
  organization_id: string | null;
  my_company_id: string | null;
  created_by: string | null;
  is_proforma?: boolean;
  created_at: string;
  event?: {
    title: string;
    name: string | null;
  };
  organization?: {
    name: string;
  };
}

function isPaidProforma(invoice: Invoice): boolean {
  return (invoice.is_proforma === true || invoice.invoice_type === 'proforma')
    && invoice.status !== 'draft'
    && invoice.status !== 'cancelled'
    && invoice.payment_status === 'paid';
}

function getInvoiceDisplayStatus(invoice: Invoice): Invoice['status'] {
  return isPaidProforma(invoice) ? 'paid' : invoice.status;
}

/** Usunąć można tylko szkic i pro formę — wystawioną fakturę anuluje się na jej karcie albo koryguje (jak w bazie). */
function isDeletableInvoiceDraft(invoice: Pick<Invoice, 'status' | 'invoice_type' | 'is_proforma'>) {
  return invoice.status === 'draft' || invoice.status === 'proforma'
    || invoice.invoice_type === 'proforma' || Boolean(invoice.is_proforma);
}

function InvoiceContextMenu({
  invoice,
  onView,
  onDelete,
  onCorrection,
  onIssueFinal,
  canManage,
  canDelete,
  isAdmin,
}: {
  invoice: Invoice;
  onView: () => void;
  onDelete: () => void;
  onCorrection: () => void;
  onIssueFinal: () => void;
  /** Wystawianie i edycja faktur tej działalności (poziom ≥ „Wystawianie faktur”). */
  canManage: boolean;
  /** Usuwanie szkicu lub pro formy — „Zarządzanie finansami” tej działalności. */
  canDelete: boolean;
  isAdmin: boolean;
}) {
  const canIssueFinal =
    (invoice.invoice_type === 'proforma' || invoice.invoice_type === 'advance') &&
    (canManage || isAdmin);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  return (
    <div ref={menuRef} className="relative">
      <button
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        className="rounded-lg p-2 text-[#e5e4e2]/60 transition-colors hover:bg-[#d3bb73]/10 hover:text-[#d3bb73]"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      {open && (
        <div
          className="absolute right-0 top-full z-[9999] mt-1 w-52 overflow-hidden rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] shadow-2xl"
          style={{ zIndex: 9999 }}
        >
          {invoice.pdf_url && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                window.open(invoice.pdf_url!, '_blank');
                setOpen(false);
              }}
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-[#e5e4e2] transition-colors hover:bg-[#d3bb73]/10"
            >
              <Download className="h-4 w-4 text-[#e5e4e2]/40" />
              Pobierz PDF
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onView();
              setOpen(false);
            }}
            className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-[#e5e4e2] transition-colors hover:bg-[#d3bb73]/10"
          >
            <Eye className="h-4 w-4 text-[#e5e4e2]/40" />
            Zobacz fakture
          </button>
          {canIssueFinal && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onIssueFinal();
                setOpen(false);
              }}
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-[#e5e4e2] transition-colors hover:bg-[#d3bb73]/10"
            >
              <FilePlus className="h-4 w-4 text-[#d3bb73]/80" />
              <span className="text-[#d3bb73]">Wystaw fakture koncowa</span>
            </button>
          )}
          {(canManage || isAdmin) && invoice.invoice_type !== 'corrective' && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onCorrection();
                setOpen(false);
              }}
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-[#e5e4e2] transition-colors hover:bg-[#d3bb73]/10"
            >
              <RotateCcw className="h-4 w-4 text-orange-400/60" />
              <span className="text-orange-400">Wystaw korekte</span>
            </button>
          )}
          {canDelete && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
                setOpen(false);
              }}
              className="flex w-full items-center gap-3 border-t border-[#d3bb73]/10 px-4 py-3 text-left text-sm text-red-400 transition-colors hover:bg-red-500/10"
            >
              <Trash2 className="h-4 w-4" />
              {invoice.status === 'draft' ? 'Usuń szkic' : 'Usuń pro formę'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function InvoicesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [canonicalBankPayments, setCanonicalBankPayments] = useState<Record<string, CanonicalBankPaymentDisplay>>({});
  const [bankPaymentReadError, setBankPaymentReadError] = useState(false);

  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<Set<string>>(new Set());
  const [showCompanyDropdown, setShowCompanyDropdown] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  // Bez ?tab= startuje Centrum finansów (bez „Podglądu finansów” widok i tak przechodzi na przegląd finansowy).
  const [activeTab, setActiveTab] = useState<
    'center' | 'dashboard' | 'local' | 'ksef' | 'external' | 'expenses' | 'commissions' | 'settings'
  >(() => (searchParams.get('tab') ? 'dashboard' : 'center'));
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [myCompanies, setMyCompanies] = useState<any[]>([]);
  const [showFinalInvoiceWizard, setShowFinalInvoiceWizard] = useState(false);
  const [finalWizardContext, setFinalWizardContext] = useState<{
    eventId: string | null;
    organizationId: string | null;
  }>({ eventId: null, organizationId: null });
  const [sortKey, setSortKey] = useState<SortKey>('issue_date');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [showSummaryDrawer, setShowSummaryDrawer] = useState(false);
  const lastInvoiceLoadErrorRef = useRef<string | null>(null);
  const companySelectionInitializedRef = useRef(false);

  const {
    isAdmin,
    loading: permissionsLoading,
  } = useCurrentEmployee();
  const { access: financeAccess, loading: financeAccessLoading, error: financeAccessError } = useInvoiceFinanceAccess();
  const isSalesView = financeAccess?.scope === 'sales';
  const visibleTab = (isSalesView && !['dashboard', 'local', 'commissions'].includes(activeTab))
    || (activeTab === 'center' && !financeAccess?.canViewCompanyFinance)
    ? 'dashboard' : activeTab;

  useEffect(() => {
    let active = true;
    setCanonicalBankPayments({});
    setBankPaymentReadError(false);
    if (financeAccess?.canViewCompanyFinance && invoices.length) {
      loadCanonicalBankPaymentDisplay(invoices)
        .then((payments) => { if (active) setCanonicalBankPayments(payments); })
        .catch(() => { if (active) setBankPaymentReadError(true); });
    }
    return () => { active = false; };
  }, [invoices, financeAccess]);

  // Widoczność wynika wyłącznie z poziomów dostępu do finansów według działalności (get_invoice_finance_access).
  // KSeF i dokumenty: co najmniej „Podgląd faktur” w którejś działalności; ustawienia: „Zarządzanie finansami”.
  const canAccessKSeF = Boolean(financeAccess && (financeAccess.isAdmin || financeAccess.invoiceViewCompanyIds.length > 0));
  const canManageInvoices = Boolean(financeAccess && (financeAccess.isAdmin || financeAccess.financeManageCompanyIds.length > 0));

  // Drzewo sekcji po lewej (`FinanceNavTree`): zakładka strony i — dla „Dokumentów i rozliczeń” — sekcja w adresie
  // (`?tab=external&section=…`), więc stare linki i powiadomienia prowadzą w to samo miejsce.
  const selectFinanceNav = useCallback(
    (item: FinanceNavItem) => {
      const tab = item.tab as typeof activeTab;
      if (isSalesView && !['dashboard', 'local', 'commissions'].includes(tab)) return;
      setActiveTab(tab);
      const params = new URLSearchParams(searchParams.toString());
      params.set('tab', tab);
      if (item.section) params.set('section', item.section);
      else params.delete('section');
      // Otwarty miesiąc wyciągów dotyczy tylko „Wyciągów i płatności”.
      if (item.section !== 'statements') {
        params.delete('statementMonth');
        params.delete('statementYear');
      }
      router.push(`/crm/invoices?${params.toString()}`, { scroll: false });
    },
    [router, searchParams, isSalesView],
  );

  useEffect(() => {
    if (permissionsLoading || financeAccessLoading || !financeAccess) return;

    const requestedTab = searchParams.get('tab');
    const supportedTabs = new Set([
      'center',
      'dashboard',
      'local',
      'ksef',
      'external',
      'expenses',
      'commissions',
      'settings',
    ]);

    // Bez wskazanej zakładki: Centrum finansów dla osób z „Podglądem finansów”, pozostali — przegląd finansowy.
    if (!requestedTab || !supportedTabs.has(requestedTab)) {
      setActiveTab(!isSalesView && financeAccess.canViewCompanyFinance ? 'center' : 'dashboard');
      return;
    }

    if (requestedTab === 'center' && (isSalesView || !financeAccess.canViewCompanyFinance)) {
      setActiveTab('dashboard');
      return;
    }

    if (isSalesView && !['dashboard', 'local', 'commissions'].includes(requestedTab)) {
      setActiveTab('dashboard');
      const params = new URLSearchParams(searchParams.toString());
      params.set('tab', 'dashboard');
      params.delete('section');
      router.replace(`/crm/invoices?${params.toString()}`, { scroll: false });
      return;
    }

    if ((requestedTab === 'ksef' || requestedTab === 'external') && !canAccessKSeF) {
      setActiveTab('dashboard');
      return;
    }

    if (requestedTab === 'expenses' && !financeAccess.canViewCompanyFinance) {
      setActiveTab('dashboard');
      return;
    }

    if (requestedTab === 'settings' && !canManageInvoices) {
      setActiveTab('dashboard');
      return;
    }

    setActiveTab(requestedTab as typeof activeTab);
  }, [canAccessKSeF, canManageInvoices, permissionsLoading, financeAccessLoading, financeAccess, isSalesView, router, searchParams]);

  // Działalności, w których pracownik ma jakikolwiek dostęp do finansów (administrator: wszystkie).
  const allowedCompanyIds = useMemo<string[] | null>(() => {
    if (!financeAccess || financeAccess.isAdmin) return null;
    return financeAccess.salesCompanyIds;
  }, [financeAccess]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }

    setSortKey(key);
    setSortDirection('desc');
  };

  const getSortIcon = (key: SortKey) => {
    if (sortKey !== key) return '↕';
    return sortDirection === 'asc' ? '↑' : '↓';
  };

  // Zakres paneli finansów: wybrane działalności, a bez wyboru („Wszystkie firmy”) — wszystkie działalności z listy
  // (bez marek bez NIP); do wczytania listy — dotychczasowy zakres uprawnień.
  const financeScopeIds = useMemo<string[] | null>(() => {
    if (selectedCompanyIds.size > 0) return Array.from(selectedCompanyIds);
    if (myCompanies.length > 0) return myCompanies.map((c) => c.id);
    return allowedCompanyIds;
  }, [selectedCompanyIds, myCompanies, allowedCompanyIds]);

  const issuableCompanyIds = useMemo<string[]>(() => {
    if (!financeAccess) return [];
    if (financeAccess.isAdmin) return myCompanies.map((c) => c.id);
    // + działalności z zakresu „Faktury za własne eventy” (tylko eventy z własnej sprzedaży — pilnuje formularz i baza).
    return Array.from(new Set([...financeAccess.invoiceIssueCompanyIds, ...(financeAccess.ownEventInvoiceCompanyIds ?? [])]));
  }, [financeAccess, myCompanies]);

  // Sprzedawca (poziom „Własna sprzedaż”) nie wystawia faktur — chyba że ma zakres „Faktury za własne eventy”.
  const canIssueAny = Boolean(financeAccess?.canIssueInvoices && issuableCompanyIds.length > 0);
  const { showConfirm } = useDialog();
  const { showSnackbar } = useSnackbar();

  const handleDeleteInvoice = async (invoice: Invoice) => {
    if (!isDeletableInvoiceDraft(invoice)) {
      showSnackbar(
        `Wystawionej faktury ${invoice.invoice_number} nie usuwa się — anuluj ją na karcie faktury (jeśli nie trafiła do nabywcy) albo wystaw korektę.`,
        'warning',
      );
      return;
    }
    if (invoice.ksef_status === 'accepted') {
      showSnackbar(
        `Nie można usunąć faktury ${invoice.invoice_number}, ponieważ została już wysłana do KSeF.`,
        'error',
      );
      return;
    }

    if (!isAdmin && canManageInvoices) {
      const confirmed = await showConfirm({
        title: 'Wymagane potwierdzenie administratora',
        message: `Usuwanie faktury ${invoice.invoice_number} wymaga potwierdzenia przez administratora. Czy na pewno chcesz kontynuowac?`,
        confirmText: 'Usun (wymaga admin)',
        cancelText: 'Anuluj',
      });
      if (!confirmed) return;
    } else if (isAdmin) {
      const confirmed = await showConfirm({
        title: 'Usuwanie faktury',
        message: `Czy na pewno chcesz usunac fakture ${invoice.invoice_number}? Tej operacji nie mozna cofnac.`,
        confirmText: 'Usun',
        cancelText: 'Anuluj',
      });
      if (!confirmed) return;
    }

    try {
      const { error } = await supabase.rpc('delete_local_invoice_and_repair_numbering', {
        p_invoice_id: invoice.id,
      });
      
      if (error) throw error;

      showSnackbar('Faktura została usunięta', 'success');
      fetchInvoices();
    } catch (err) {
      console.error('Error deleting invoice:', err);
      const message = err && typeof err === 'object' && 'message' in err ? String((err as { message?: unknown }).message || '') : '';
      showSnackbar(message || 'Błąd podczas usuwania faktury', 'error');
    }
  };

  const handleCreateCorrection = async (invoice: Invoice) => {
    if (!isAdmin && canManageInvoices) {
      const confirmed = await showConfirm({
        title: 'Wymagane potwierdzenie administratora',
        message: `Wystawienie korekty do faktury ${invoice.invoice_number} wymaga potwierdzenia przez administratora. Czy na pewno chcesz kontynuowac?`,
        confirmText: 'Wystaw korekte (wymaga admin)',
        cancelText: 'Anuluj',
      });
      if (!confirmed) return;
    }

    router.push(`/crm/invoices/new?type=corrective&related=${invoice.id}`);
  };

  const companyDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (companyDropdownRef.current && !companyDropdownRef.current.contains(e.target as Node)) {
        setShowCompanyDropdown(false);
      }
    };
    if (showCompanyDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showCompanyDropdown]);

  useEffect(() => {
    if (permissionsLoading || financeAccessLoading) return;
    if (!financeAccess || financeAccess.scope === 'none') {
      setInvoices([]);
      setMyCompanies([]);
      setLoading(false);
      return;
    }
    setInvoices([]);
    fetchInvoices();
    fetchMyCompanies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowedCompanyIds, permissionsLoading, financeAccessLoading, financeAccess, activeTab]);

  const fetchMyCompanies = async () => {
    try {
      const { data, error } = await supabase
        .from('my_companies')
        .select('id, name, is_default, nip')
        .eq('is_active', true)
        .order('is_default', { ascending: false });

      if (error) throw error;
      // Finanse prowadzi się dla działalności (firm z NIP) — marki bez NIP (np. Event Rulers) są pomijane.
      const entities = (data || []).filter((c: any) => String(c.nip || '').trim() !== '');
      const filtered = allowedCompanyIds
        ? entities.filter((c: any) => allowedCompanyIds.includes(c.id))
        : entities;
      setMyCompanies(filtered);
      if (!companySelectionInitializedRef.current && filtered.length > 0) {
        const defaultCompany = filtered.find((company: any) => company.is_default) || filtered[0];
        setSelectedCompanyIds(new Set([defaultCompany.id]));
        companySelectionInitializedRef.current = true;
      }
    } catch (err) {
      console.error('Error fetching companies:', err);
    }
  };

  const fetchInvoices = async () => {
    if (!financeAccess || financeAccess.scope === 'none') return;
    try {
      let query = supabase
        .from('invoices')
        .select(
          `
          *,
          event:events!invoices_event_id_fkey(name),
          organization:organizations!invoices_organization_id_fkey(name),
          service_recipient_organization:organizations!invoices_service_recipient_organization_id_fkey(name),
          my_company:my_companies(id, name)
        `,
        )
        .order('issue_date', { ascending: false });

      // RLS zwraca tylko faktury działalności z odpowiednim poziomem: „Własna sprzedaż” — własne faktury
      // i faktury sprzedanych przez siebie wydarzeń, wyższe poziomy — wszystkie faktury działalności.
      if (allowedCompanyIds) {
        query = query.in('my_company_id', allowedCompanyIds);
      }

      const { data, error } = await query;

      if (error) {
        console.error('Error fetching invoices:', error);
        const errorKey = `${error.code || 'unknown'}:${error.message}`;
        if (lastInvoiceLoadErrorRef.current !== errorKey) {
          lastInvoiceLoadErrorRef.current = errorKey;
          showSnackbar('Nie udało się pobrać lokalnych faktur i proform.', 'error');
        }
        return;
      }

      lastInvoiceLoadErrorRef.current = null;
      setInvoices(data || []);
    } catch (err) {
      console.error('Error:', err);
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (invoice: Invoice) => {
    if (isPaidProforma(invoice)) {
      return <SystemBadge value="paid" label="Opłacona" />;
    }
    const status = invoice.status;
    const statusConfig = {
      draft: {
        label: 'Szkic',
        color: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
        icon: Clock,
      },
      proforma: {
        label: 'Proforma',
        color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
        icon: FileText,
      },
      issued: {
        label: 'Wystawiona',
        color: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
        icon: FileText,
      },
      sent: {
        label: 'Wysłana',
        color: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
        icon: Send,
      },
      paid: {
        label: 'Opłacona',
        color: 'bg-green-500/20 text-green-400 border-green-500/30',
        icon: CheckCircle,
      },
      overdue: {
        label: 'Przeterminowana',
        color: 'bg-red-500/20 text-red-400 border-red-500/30',
        icon: Clock,
      },
      cancelled: {
        label: 'Anulowana',
        color: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
        icon: XCircle,
      },
    };

    const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.draft;
    const Icon = config.icon;

    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${config.color}`}
      >
        <Icon className="h-3.5 w-3.5" />
        {config.label}
      </span>
    );
  };

  const getTypeBadge = (type: string) => {
    const typeLabels = {
      vat: 'Faktura VAT',
      proforma: 'Faktura Proforma',
      advance: 'Zaliczkowa',
      final: 'Końcowa',
      corrective: 'Korygująca',
    };

    return (
      <span className="rounded bg-[#1c1f33] px-2 py-1 text-xs text-[#e5e4e2]/60">
        {typeLabels[type as keyof typeof typeLabels] || type}
      </span>
    );
  };

  const getRowColor = (invoice: Invoice) => {
    if (getInvoiceDisplayStatus(invoice) === 'paid') return 'bg-green-500/[0.06] hover:bg-green-500/[0.12]';
    if (invoice.invoice_type === 'corrective') return 'bg-red-500/[0.06] hover:bg-red-500/[0.12]';
    if (invoice.invoice_type === 'advance') return 'bg-amber-500/[0.06] hover:bg-amber-500/[0.12]';
    if (invoice.invoice_type === 'proforma') return 'bg-blue-500/[0.04] hover:bg-blue-500/[0.08]';
    return 'hover:bg-[#0f1119]';
  };

  const getCardBorderColor = (invoice: Invoice) => {
    if (getInvoiceDisplayStatus(invoice) === 'paid') return 'border-l-green-500';
    if (invoice.invoice_type === 'corrective') return 'border-l-red-500';
    if (invoice.invoice_type === 'advance') return 'border-l-amber-500';
    if (invoice.invoice_type === 'proforma') return 'border-l-blue-400';
    return 'border-l-[#d3bb73]/30';
  };

  const filteredInvoices = useMemo(() => {
    const filtered = invoices.filter((invoice) => {
      const matchesSearch =
        invoice.invoice_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
        invoice.buyer_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (invoice.buyer_nip && invoice.buyer_nip.includes(searchTerm));

      const matchesType = filterType === 'all' || invoice.invoice_type === filterType;
      const matchesStatus = filterStatus === 'all'
        || invoice.status === filterStatus
        || (filterStatus === 'paid' && isPaidProforma(invoice));
      const matchesCompany =
        selectedCompanyIds.size === 0 || selectedCompanyIds.has((invoice as any).my_company_id);

      if (allowedCompanyIds) {
        const cid = invoice.my_company_id;
        if (!cid || !allowedCompanyIds.includes(cid)) return false;
      }

      return matchesSearch && matchesType && matchesStatus && matchesCompany;
    });

    const collator = new Intl.Collator('pl-PL', {
      numeric: true,
      sensitivity: 'base',
    });

    return [...filtered].sort((a, b) => {
      const direction = sortDirection === 'asc' ? 1 : -1;

      if (sortKey === 'invoice_number') {
        return collator.compare(a.invoice_number || '', b.invoice_number || '') * direction;
      }

      if (sortKey === 'buyer_name') {
        return collator.compare(a.buyer_name || '', b.buyer_name || '') * direction;
      }

      if (sortKey === 'issue_date' || sortKey === 'payment_due_date') {
        const left = a[sortKey];
        const right = b[sortKey];
        if (!left || !right) return left ? -1 : right ? 1 : 0;
        return (new Date(left).getTime() - new Date(right).getTime()) * direction;
      }

      if (sortKey === 'total_net' || sortKey === 'total_gross') {
        return (Number(a[sortKey]) - Number(b[sortKey])) * direction;
      }

      if (sortKey === 'status') {
        return collator.compare(getInvoiceDisplayStatus(a), getInvoiceDisplayStatus(b)) * direction;
      }

      return 0;
    });
  }, [
    invoices,
    searchTerm,
    filterType,
    filterStatus,
    selectedCompanyIds,
    allowedCompanyIds,
    sortKey,
    sortDirection,
  ]);

  const summaryInvoices = filteredInvoices.filter(
    (inv) => inv.invoice_type !== 'proforma' && inv.invoice_type !== 'advance',
  );
  const totalNet = summaryInvoices.reduce((sum, inv) => sum + Number(inv.total_net), 0);
  const totalGross = summaryInvoices.reduce((sum, inv) => sum + Number(inv.total_gross), 0);
  const paidAmount = summaryInvoices
    .filter((inv) => inv.status === 'paid')
    .reduce((sum, inv) => sum + Number(inv.total_gross), 0);

  if (financeAccessLoading || permissionsLoading) {
    return <div className="p-6 text-sm text-[#e5e4e2]/60">Sprawdzanie dostępu do finansów…</div>;
  }
  if (financeAccessError || !financeAccess || financeAccess.scope === 'none') {
    return <div role="alert" className="p-6 text-sm text-[#e5e4e2]/70">{financeAccessError || 'Brak dostępu do faktur i wyników sprzedaży.'}</div>;
  }
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-[#e5e4e2]/60">Ładowanie...</div>
      </div>
    );
  }

  const workspaceNavItem = (id: WorkspaceSection): FinanceNavItem => {
    const section = WORKSPACE_SECTIONS.find((item) => item.id === id) || WORKSPACE_SECTIONS[0];
    return { key: `external:${section.id}`, label: section.label, detail: section.detail, icon: section.icon, tab: 'external', section: section.id };
  };
  // Grupy jak części Finansów na Macu; widoczność jak dawne zakładki (Podgląd finansów, Podgląd faktur, Zarządzanie finansami).
  const financeNavGroups: FinanceNavGroup[] = isSalesView
    ? [{
        label: 'Sprzedaż',
        items: [
          { key: 'dashboard', label: 'Przegląd finansowy', detail: 'Wyniki Twojej sprzedaży', icon: DollarSign, tab: 'dashboard' },
          { key: 'local', label: 'Moje faktury', detail: 'Faktury wystawione przez Ciebie', icon: Building, tab: 'local' },
          { key: 'commissions', label: 'Sprzedawcy i prowizje', detail: 'Sprzedawcy pod Twoją opieką', icon: Banknote, tab: 'commissions' },
        ],
      }]
    : [
        {
          label: 'Przegląd',
          items: [
            ...(financeAccess.canViewCompanyFinance
              ? [{ key: 'center', label: 'Centrum finansów', detail: 'Gotówka, należności, podatki, prognoza', icon: Scale, tab: 'center' }]
              : []),
            { key: 'dashboard', label: 'Przegląd finansowy', detail: 'Przychody, koszty i wynik', icon: DollarSign, tab: 'dashboard' },
          ],
        },
        ...(canAccessKSeF
          ? [
              { label: 'Bank', items: [workspaceNavItem('statements'), workspaceNavItem('reconciliation')] },
              {
                label: 'Podatki i terminy',
                items: [workspaceNavItem('deadlines'), workspaceNavItem('declarations'), workspaceNavItem('recurring'), workspaceNavItem('accountant')],
              },
            ]
          : []),
        {
          label: 'Dokumenty',
          items: [
            ...(canAccessKSeF ? [workspaceNavItem('documents')] : []),
            { key: 'local', label: 'Faktury sprzedaży', detail: 'Rejestr sprzedaży, proformy, szkice', icon: Building, tab: 'local' },
            ...(canAccessKSeF
              ? [
                  { key: 'ksef', label: 'KSeF', detail: 'Wystawione i otrzymane, synchronizacja', icon: FileText, tab: 'ksef' },
                  workspaceNavItem('external'),
                  workspaceNavItem('contracts'),
                ]
              : []),
          ],
        },
        {
          label: 'Koszty i rozliczenia',
          items: [
            ...(financeAccess.canViewCompanyFinance
              ? [{ key: 'expenses', label: 'Koszty i wypłaty', detail: 'Wypłaty, gotówka, koszty bez dokumentu', icon: WalletCards, tab: 'expenses' }]
              : []),
            { key: 'commissions', label: 'Sprzedawcy i prowizje', detail: 'Prowizje i rozliczenia sprzedawców', icon: Banknote, tab: 'commissions' },
          ],
        },
        ...(canManageInvoices
          ? [{ label: 'Ustawienia', items: [{ key: 'settings', label: 'Ustawienia faktur', detail: 'Numeracja, dane działalności, KSeF', icon: Settings, tab: 'settings' }] }]
          : []),
      ];
  const activeFinanceNav = visibleTab === 'external'
    ? `external:${requestedWorkspaceSection(searchParams.get('section'))}`
    : visibleTab;

  return (
    <PermissionGuard>
      <div className="min-h-screen min-w-0 overflow-x-hidden bg-[#0a0d1a] p-3 sm:p-6">
        <div className="w-full min-w-0">
          {/* Header */}
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="mb-2 text-3xl font-light text-[#e5e4e2]">{isSalesView ? 'Moja sprzedaż i faktury' : 'Finanse'}</h1>
              <p className="text-[#e5e4e2]/60">{isSalesView ? 'Wyniki Twojej sprzedaży, wystawione przez Ciebie faktury i sprzedawcy pod Twoją opieką.' : 'Analizuj wyniki, przepływy, koszty i dokumenty finansowe'}</p>
            </div>

            <div className="ml-auto flex w-full min-w-0 items-center justify-end gap-2 sm:w-auto sm:gap-3">
              {/* Global company multi-select */}
              {myCompanies.length > 1 && (
                <div
                  className="relative min-w-0 max-w-[calc(100%-3rem)] sm:max-w-80"
                  ref={companyDropdownRef}
                >
                  <button
                    onClick={() => setShowCompanyDropdown((prev) => !prev)}
                    className={`flex max-w-full min-w-0 items-center gap-2 rounded-lg border px-3 py-2.5 text-sm transition-colors sm:px-4 ${
                      selectedCompanyIds.size > 0
                        ? 'border-[#d3bb73] bg-[#d3bb73]/10 text-[#d3bb73]'
                        : 'border-[#d3bb73]/20 bg-[#1c1f33] text-[#e5e4e2]/70 hover:border-[#d3bb73]/40'
                    }`}
                  >
                    <Building2 className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 truncate">
                      {selectedCompanyIds.size === 0
                        ? 'Wszystkie firmy'
                        : selectedCompanyIds.size === 1
                          ? myCompanies.find((c) => selectedCompanyIds.has(c.id))?.name || '1 firma'
                          : `${selectedCompanyIds.size} firm`}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                  </button>

                  {showCompanyDropdown && (
                    <div className="absolute right-0 top-full z-50 mt-2 w-[min(18rem,calc(100vw-1.5rem))] rounded-xl border border-[#d3bb73]/20 bg-[#1c1f33] p-2 shadow-2xl">
                      <button
                        onClick={() => {
                          setSelectedCompanyIds(new Set());
                        }}
                        className={`mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                          selectedCompanyIds.size === 0
                            ? 'bg-[#d3bb73]/10 text-[#d3bb73]'
                            : 'text-[#e5e4e2]/70 hover:bg-[#e5e4e2]/5'
                        }`}
                      >
                        <div
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            selectedCompanyIds.size === 0
                              ? 'border-[#d3bb73] bg-[#d3bb73]'
                              : 'border-[#e5e4e2]/30'
                          }`}
                        >
                          {selectedCompanyIds.size === 0 && (
                            <Check className="h-3 w-3 text-[#1c1f33]" />
                          )}
                        </div>
                        Wszystkie firmy
                      </button>
                      <div className="my-1 border-t border-[#d3bb73]/10" />
                      {myCompanies.map((company) => {
                        const isChecked = selectedCompanyIds.has(company.id);
                        return (
                          <button
                            key={company.id}
                            onClick={() => {
                              setSelectedCompanyIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(company.id)) {
                                  next.delete(company.id);
                                } else {
                                  next.add(company.id);
                                }
                                return next;
                              });
                            }}
                            className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                              isChecked
                                ? 'bg-[#d3bb73]/10 text-[#e5e4e2]'
                                : 'text-[#e5e4e2]/70 hover:bg-[#e5e4e2]/5'
                            }`}
                          >
                            <div
                              className={`flex h-4 w-4 items-center justify-center rounded border ${
                                isChecked ? 'border-[#d3bb73] bg-[#d3bb73]' : 'border-[#e5e4e2]/30'
                              }`}
                            >
                              {isChecked && <Check className="h-3 w-3 text-[#1c1f33]" />}
                            </div>
                            {company.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="shrink-0">
                <ResponsiveActionBar
                  mobileBreakpoint={1180}
                  actions={
                    canIssueAny
                      ? [
                          {
                            label: 'Faktura końcowa',
                            onClick: () => setShowFinalInvoiceWizard(true),
                            icon: <FileText className="h-5 w-5" />,
                            variant: 'default',
                          },
                          {
                            label: 'Wystaw fakturę',
                            onClick: () => router.push('/crm/invoices/new'),
                            icon: <Plus className="h-5 w-5" />,
                            variant: 'primary',
                          },
                        ]
                      : []
                  }
                />
              </div>
            </div>
          </div>

          <div className="min-w-0 xl:flex xl:items-start xl:gap-6">
            <FinanceNavTree groups={financeNavGroups} active={activeFinanceNav} onSelect={selectFinanceNav} />
            <div className="min-w-0 flex-1">
          {visibleTab === 'center' && financeAccess.canViewCompanyFinance ? (
            <FinanceCenterPanel filterCompanyIds={financeScopeIds} />
          ) : visibleTab === 'dashboard' ? (
            <CanonicalFinancialDashboard
              filterCompanyIds={selectedCompanyIds.size > 0 ? Array.from(selectedCompanyIds) : null}
            />
          ) : visibleTab === 'ksef' && canAccessKSeF ? (
            <KSeFIntegrationPanel
              filterCompanyIds={selectedCompanyIds.size > 0 ? Array.from(selectedCompanyIds) : null}
            />
          ) : visibleTab === 'external' && canAccessKSeF ? (
            <AccountingWorkspaceTab filterCompanyIds={financeScopeIds} sectionNavigation={false} />
          ) : visibleTab === 'expenses' && financeAccess.canViewCompanyFinance ? (
            <FinancialEntriesTab />
          ) : visibleTab === 'commissions' ? (
            <CommissionRegisterPanel
              filterCompanyIds={financeScopeIds}
              canManage={financeAccess.canManageCompanyFinance}
            />
          ) : visibleTab === 'settings' && canManageInvoices ? (
            <InvoiceSettingsTab />
          ) : (
            <>
              {/* Original content */}

              <div className="mb-4 rounded-xl border border-[#d3bb73]/15 bg-[#d3bb73]/5 px-4 py-3 text-sm text-[#e5e4e2]/70">
                Rejestr sprzedaży obejmuje faktury lokalne i wystawione w KSeF oraz proformy i szkice.
                Powiązane faktury mają wspólny stan płatności. Faktury zakupowe pozostają w zakładce KSeF.
              </div>

              {financeAccess.canViewCompanyFinance && <KsefLocalSalesSyncIssues
                companyIds={financeScopeIds}
                canManage={canManageInvoices && financeAccess.canManageCompanyFinance}
                onSynced={() => void fetchInvoices()}
              />}
              {/* Stats */}
              <div className="mb-6 overflow-hidden rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33]">
                <button
                  type="button"
                  onClick={() => setShowSummaryDrawer((prev) => !prev)}
                  className="flex w-full items-center justify-between px-5 py-3 text-left transition-colors hover:bg-[#d3bb73]/5"
                >
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-[#d3bb73]" />
                      <span className="text-sm text-[#e5e4e2]/60">Faktury:</span>
                      <span className="text-sm font-medium text-[#e5e4e2]">
                        {filteredInvoices.length}
                      </span>
                    </div>

                    <div className="hidden items-center gap-2 sm:flex">
                      <DollarSign className="h-4 w-4 text-[#d3bb73]" />
                      <span className="text-sm text-[#e5e4e2]/60">Brutto:</span>
                      <span className="text-sm font-medium text-[#d3bb73]">
                        {totalGross.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zł
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-[#e5e4e2]/50">
                    <span>{showSummaryDrawer ? 'Ukryj podsumowanie' : 'Pokaż podsumowanie'}</span>
                    {showSummaryDrawer ? (
                      <ChevronUp className="h-4 w-4 text-[#d3bb73]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[#d3bb73]" />
                    )}
                  </div>
                </button>

                {showSummaryDrawer && (
                  <div className="grid grid-cols-1 gap-4 border-t border-[#d3bb73]/10 p-5 md:grid-cols-4">
                    <div className="rounded-lg border border-[#d3bb73]/10 bg-[#0a0d1a] p-4">
                      <div className="mb-2 flex items-center gap-2">
                        <FileText className="h-4 w-4 text-[#d3bb73]" />
                        <span className="text-xs text-[#e5e4e2]/50">Wszystkie faktury</span>
                      </div>
                      <div className="text-xl font-light text-[#e5e4e2]">
                        {filteredInvoices.length}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#d3bb73]/10 bg-[#0a0d1a] p-4">
                      <div className="mb-2 flex items-center gap-2">
                        <DollarSign className="h-4 w-4 text-blue-400" />
                        <span className="text-xs text-[#e5e4e2]/50">Suma netto</span>
                      </div>
                      <div className="text-xl font-light text-[#e5e4e2]">
                        {totalNet.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zł
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#d3bb73]/10 bg-[#0a0d1a] p-4">
                      <div className="mb-2 flex items-center gap-2">
                        <DollarSign className="h-4 w-4 text-[#d3bb73]" />
                        <span className="text-xs text-[#e5e4e2]/50">Suma brutto</span>
                      </div>
                      <div className="text-xl font-light text-[#d3bb73]">
                        {totalGross.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zł
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#d3bb73]/10 bg-[#0a0d1a] p-4">
                      <div className="mb-2 flex items-center gap-2">
                        <CheckCircle className="h-4 w-4 text-green-400" />
                        <span className="text-xs text-[#e5e4e2]/50">Opłacone</span>
                      </div>
                      <div className="text-xl font-light text-green-400">
                        {paidAmount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zł
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Filters */}
              <div className="mb-6 rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
                <div className="flex flex-col gap-4 lg:flex-row">
                  <div className="flex-1">
                    <div className="crm-search-field relative rounded-lg border bg-[#0a0d1a]">
                      <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#e5e4e2]/40" />
                      <input
                        type="text"
                        placeholder="Szukaj po numerze, nazwie lub NIP..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="crm-search-input w-full rounded-lg bg-transparent py-3 pl-12 pr-4 text-[#e5e4e2] outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex overflow-hidden rounded-lg border border-[#d3bb73]/20">
                      <button
                        onClick={() => setViewMode('table')}
                        className={`flex items-center gap-1.5 px-3 py-3 text-sm transition-colors ${
                          viewMode === 'table'
                            ? 'bg-[#d3bb73]/20 text-[#d3bb73]'
                            : 'text-[#e5e4e2]/50 hover:text-[#e5e4e2]'
                        }`}
                        title="Widok tabeli"
                      >
                        <Table2 className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => setViewMode('cards')}
                        className={`flex items-center gap-1.5 border-l border-[#d3bb73]/20 px-3 py-3 text-sm transition-colors ${
                          viewMode === 'cards'
                            ? 'bg-[#d3bb73]/20 text-[#d3bb73]'
                            : 'text-[#e5e4e2]/50 hover:text-[#e5e4e2]'
                        }`}
                        title="Widok kart"
                      >
                        <LayoutGrid className="h-4 w-4" />
                      </button>
                    </div>
                    <button
                      onClick={() => setShowFilters(!showFilters)}
                      className={`flex items-center gap-2 rounded-lg border px-4 py-3 transition-colors ${
                        showFilters
                          ? 'border-[#d3bb73] bg-[#d3bb73] text-[#1c1f33]'
                          : 'border-[#d3bb73]/20 bg-[#0a0d1a] text-[#e5e4e2] hover:border-[#d3bb73]/40'
                      }`}
                    >
                      <Filter className="h-5 w-5" />
                      Filtry
                    </button>
                  </div>
                </div>

                {showFilters && (
                  <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#d3bb73]/10 pt-4 md:grid-cols-2">
                    <div>
                      <label className="mb-2 block text-sm text-[#e5e4e2]/60">Typ faktury</label>
                      <select
                        value={filterType}
                        onChange={(e) => setFilterType(e.target.value)}
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                      >
                        <option value="all">Wszystkie typy</option>
                        <option value="vat">Faktura VAT</option>
                        <option value="proforma">Proforma</option>
                        <option value="advance">Zaliczkowa</option>
                        <option value="final">Końcowa</option>
                        <option value="corrective">Korygująca</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-2 block text-sm text-[#e5e4e2]/60">Status</label>
                      <select
                        value={filterStatus}
                        onChange={(e) => setFilterStatus(e.target.value)}
                        className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-4 py-2 text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
                      >
                        <option value="all">Wszystkie statusy</option>
                        <option value="draft">Szkic</option>
                        <option value="proforma">Proforma</option>
                        <option value="issued">Wystawiona</option>
                        <option value="sent">Wysłana</option>
                        <option value="paid">Opłacona</option>
                        <option value="overdue">Przeterminowana</option>
                        <option value="cancelled">Anulowana</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {filteredInvoices.length === 0 ? (
                <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] py-16 text-center">
                  <FileText className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
                  <p className="mb-4 text-[#e5e4e2]/60">
                    {invoices.length === 0 ? 'Brak faktur' : 'Brak wyników wyszukiwania'}
                  </p>
                  {invoices.length === 0 && canIssueAny && (
                    <button
                      onClick={() => router.push('/crm/invoices/new')}
                      className="text-[#d3bb73] hover:text-[#d3bb73]/80"
                    >
                      Wystaw pierwszą fakturę
                    </button>
                  )}
                </div>
              ) : viewMode === 'table' ? (
                <div className="overflow-hidden rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33]">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="border-b border-[#d3bb73]/10 bg-[#0f1119]">
                        <tr>
                          <th
                            onClick={() => handleSort('invoice_number')}
                            className="cursor-pointer px-4 py-2 text-left text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60 transition-colors hover:text-[#d3bb73]"
                          >
                            Numer {getSortIcon('invoice_number')}
                          </th>
                          <th
                            onClick={() => handleSort('invoice_type')}
                            className="cursor-pointer px-4 py-2 text-left text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60 transition-colors hover:text-[#d3bb73]"
                          >
                            Typ
                          </th>
                          <th
                            onClick={() => handleSort('buyer_name')}
                            className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60"
                          >
                            Nabywca
                          </th>
                          <th className="hidden px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60 lg:table-cell">
                            Firma
                          </th>
                          <th
                            onClick={() => handleSort('issue_date')}
                            className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60"
                          >
                            Data wystawienia
                          </th>
                          <th
                            onClick={() => handleSort('payment_due_date')}
                            className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60"
                          >
                            Termin platnosci
                          </th>
                          <th
                            onClick={() => handleSort('total_net')}
                            className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60"
                          >
                            Netto
                          </th>
                          <th
                            onClick={() => handleSort('total_gross')}
                            className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60"
                          >
                            Brutto
                          </th>
                          <th
                            onClick={() => handleSort('status')}
                            className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60"
                          >
                            Status
                          </th>
                          <th className="px-4 py-2 text-right text-xs font-medium uppercase tracking-wider text-[#e5e4e2]/60">
                            Akcje
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#d3bb73]/5">
                        {filteredInvoices.map((invoice) => (
                          <tr
                            key={invoice.id}
                            className={`cursor-pointer transition-colors ${getRowColor(invoice)}`}
                            onClick={() => router.push(`/crm/invoices/${invoice.id}`)}
                          >
                            <td className="whitespace-nowrap px-4 py-3.5">
                              <div className="font-medium text-[#e5e4e2]">
                                {invoice.invoice_number}
                              </div>
                              {invoice.event && (
                                <div className="mt-0.5 text-xs text-[#e5e4e2]/40">
                                  {invoice.event.name}
                                </div>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3.5">
                              {getTypeBadge(invoice.invoice_type)}
                            </td>
                            <td className="px-3 py-3.5">
                              <div className="max-w-[200px] truncate text-[#e5e4e2]">
                                {invoice.buyer_name}
                              </div>
                              {invoice.buyer_nip && (
                                <div className="mt-0.5 text-xs text-[#e5e4e2]/40">
                                  NIP: {invoice.buyer_nip}
                                </div>
                              )}
                            </td>
                            <td className="hidden whitespace-nowrap px-6 py-3.5 lg:table-cell">
                              <div className="text-xs text-[#e5e4e2]/50">
                                {(invoice as any).my_company?.name || '-'}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-6 py-3.5 text-sm text-[#e5e4e2]/80">
                              {new Date(invoice.issue_date).toLocaleDateString('pl-PL')}
                            </td>
                            <td className="whitespace-nowrap px-6 py-3.5">
                              <div className="flex items-center gap-1.5 text-sm text-[#e5e4e2]/80">
                                <Calendar className="h-3.5 w-3.5 text-[#e5e4e2]/30" />
                                {invoice.correction_kind === 'party_data' ? 'Nie dotyczy' : invoice.payment_due_date ? new Date(invoice.payment_due_date).toLocaleDateString('pl-PL') : '—'}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-6 py-3.5 text-right text-sm text-[#e5e4e2]/70">
                              {Number(invoice.total_net).toLocaleString('pl-PL', {
                                minimumFractionDigits: 2,
                              })}{' '}
                              zl
                            </td>
                            <td className="whitespace-nowrap px-6 py-3.5 text-right">
                              <div className="font-medium text-[#d3bb73]">
                                {Number(invoice.total_gross).toLocaleString('pl-PL', {
                                  minimumFractionDigits: 2,
                                })}{' '}
                                zl
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3.5">
                              <div className="flex items-center gap-2">
                                {getStatusBadge(invoice)}
                                {invoice.ksef_status && (
                                  <span
                                    className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                      invoice.ksef_status === 'accepted'
                                        ? 'bg-green-500/20 text-green-400'
                                        : invoice.ksef_status === 'rejected'
                                          ? 'bg-red-500/20 text-red-400'
                                          : 'bg-blue-500/20 text-blue-400'
                                    }`}
                                  >
                                    KSeF
                                  </span>
                                )}
                              </div>
                              {canonicalBankPayments[invoice.id] && (
                                <div className="mt-1 max-w-xs whitespace-normal text-xs text-emerald-300">
                                  {formatCanonicalBankPayment(canonicalBankPayments[invoice.id])}
                                </div>
                              )}
                              {bankPaymentReadError && invoice.ksef_status === 'accepted' && (
                                <div className="mt-1 text-xs text-amber-300">Nie odczytano rozliczeń z wyciągu.</div>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-6 py-3.5 text-right">
                              <div className="flex items-center justify-end">
                                <InvoiceContextMenu
                                  invoice={invoice}
                                  onView={() => router.push(`/crm/invoices/${invoice.id}`)}
                                  onDelete={() => handleDeleteInvoice(invoice)}
                                  onCorrection={() => handleCreateCorrection(invoice)}
                                  onIssueFinal={() => {
                                    setFinalWizardContext({
                                      eventId: invoice.event_id,
                                      organizationId: invoice.organization_id,
                                    });
                                    setShowFinalInvoiceWizard(true);
                                  }}
                                  canManage={canManageInvoiceRow(financeAccess, invoice)}
                                  canDelete={isDeletableInvoiceDraft(invoice)
                                    && canFinanceCompany(financeAccess, invoice.my_company_id, 'finance_manage')}
                                  isAdmin={isAdmin}
                                />
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-[#d3bb73]/10 bg-[#0f1119] px-6 py-3">
                    <div className="flex items-center justify-between text-xs text-[#e5e4e2]/40">
                      <span>
                        {filteredInvoices.length}{' '}
                        {filteredInvoices.length === 1
                          ? 'faktura'
                          : filteredInvoices.length < 5
                            ? 'faktury'
                            : 'faktur'}
                      </span>
                      <div className="flex items-center gap-6">
                        <span>
                          Netto:{' '}
                          <span className="text-[#e5e4e2]/70">
                            {totalNet.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl
                          </span>
                        </span>
                        <span>
                          Brutto:{' '}
                          <span className="font-medium text-[#d3bb73]">
                            {totalGross.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zl
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {filteredInvoices.map((invoice) => (
                    <div
                      key={invoice.id}
                      className={`cursor-pointer rounded-xl border border-l-4 border-[#d3bb73]/10 bg-[#1c1f33] p-5 transition-all hover:border-[#d3bb73]/20 hover:shadow-lg ${getCardBorderColor(invoice)}`}
                      onClick={() => router.push(`/crm/invoices/${invoice.id}`)}
                    >
                      <div className="mb-3 flex items-start justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[#e5e4e2]">{invoice.invoice_number}</div>
                          <div className="mt-0.5 text-xs text-[#e5e4e2]/40">
                            {getTypeBadge(invoice.invoice_type)}
                          </div>
                        </div>
                        <div className="ml-3 flex items-center gap-2">
                          {getStatusBadge(invoice)}
                          {invoice.ksef_status && (
                            <span
                              className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                invoice.ksef_status === 'accepted'
                                  ? 'bg-green-500/20 text-green-400'
                                  : invoice.ksef_status === 'rejected'
                                    ? 'bg-red-500/20 text-red-400'
                                    : 'bg-blue-500/20 text-blue-400'
                              }`}
                            >
                              KSeF
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mb-3">
                        <div className="truncate text-sm text-[#e5e4e2]/80">
                          {invoice.buyer_name}
                        </div>
                        {invoice.buyer_nip && (
                          <div className="text-xs text-[#e5e4e2]/40">NIP: {invoice.buyer_nip}</div>
                        )}
                      </div>
                      {canonicalBankPayments[invoice.id] && (
                        <div className="mb-3 text-xs text-emerald-300">
                          {formatCanonicalBankPayment(canonicalBankPayments[invoice.id])}
                        </div>
                      )}
                      {bankPaymentReadError && invoice.ksef_status === 'accepted' && (
                        <div className="mb-3 text-xs text-amber-300">Nie odczytano rozliczeń z wyciągu.</div>
                      )}

                      {invoice.event && (
                        <div className="mb-3 truncate text-xs text-[#e5e4e2]/40">
                          {invoice.event.name}
                        </div>
                      )}

                      <div className="flex items-end justify-between border-t border-[#d3bb73]/10 pt-3">
                        <div className="space-y-1 text-xs text-[#e5e4e2]/50">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="h-3 w-3" />
                            {new Date(invoice.issue_date).toLocaleDateString('pl-PL')}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Clock className="h-3 w-3" />
                            Termin: {invoice.correction_kind === 'party_data' ? 'Nie dotyczy' : invoice.payment_due_date ? new Date(invoice.payment_due_date).toLocaleDateString('pl-PL') : '—'}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-[#e5e4e2]/40">
                            {Number(invoice.total_net).toLocaleString('pl-PL', {
                              minimumFractionDigits: 2,
                            })}{' '}
                            zl netto
                          </div>
                          <div className="text-lg font-medium text-[#d3bb73]">
                            {Number(invoice.total_gross).toLocaleString('pl-PL', {
                              minimumFractionDigits: 2,
                            })}{' '}
                            zl
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
            </div>
          </div>
        </div>
      </div>
      {showFinalInvoiceWizard && (
        <FinalInvoiceWizardModal
          onClose={() => setShowFinalInvoiceWizard(false)}
          initialEventId={finalWizardContext.eventId}
          initialOrganizationId={finalWizardContext.organizationId}
          onCreated={(id) => {
            setShowFinalInvoiceWizard(false);
            router.push(`/crm/invoices/${id}`);
          }}
        />
      )}
    </PermissionGuard>
  );
}
