'use client';

import SystemBadge from '@/components/UI/SystemBadge';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  Car,
  ArrowLeft,
  CreditCard as Edit,
  Fuel,
  Wrench,
  Shield,
  Calendar,
  MapPin,
  Gauge,
  Plus,
  AlertTriangle,
  Clock,
  User,
  Trash2,
  Activity,
  Navigation,
  Image as ImageIcon,
  X,
  TrendingUp,
  Loader2,
  FileText,
} from 'lucide-react';

import { useVehicleDetail } from '@/app/(crm)/crm/fleet/hooks/useVehicleDetail';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';

import AddMaintenanceModal from '@/components/crm/AddMaintenanceModal';
import AddInsuranceModal from '@/components/crm/AddInsuranceModal';
import AddFuelEntryModal from '@/components/crm/AddFuelEntryModal';
import VehicleGallery from '@/components/crm/VehicleGallery';
import VehicleDocumentsPanel from '@/components/crm/VehicleDocumentsPanel';
import VehicleAttributesPanel from '@/components/crm/VehicleAttributesPanel';
import VehicleLicenseRequirementsPanel from '@/components/crm/VehicleLicenseRequirementsPanel';
import VehicleSingleTimeline from '@/components/crm/VehicleSingleTimeline';
import VehicleHandoverModal from '@/components/crm/VehicleHandoverModal';

interface Vehicle {
  id: string;
  vehicle_type: string;
  name: string;
  brand: string;
  model: string;
  year: number;
  registration_number: string;
  vin: string;
  status: string;
  category: string;
  fuel_type: string;
  average_fuel_consumption?: number | null;
  energy_price_per_kwh?: number | null;
  current_mileage: number;
  color: string;
  power_hp: number;
  engine_capacity: number;
  transmission: string;
  ownership_type: string;
  purchase_date: string;
  purchase_price: number;
  description: string;
  notes: string;
  created_at: string;
  in_use?: boolean;
  in_use_by?: string | null;
  in_use_event?: string | null;
  in_use_event_id?: string | null;
  in_use_driver_id?: string | null;
  in_use_event_vehicle_id?: string | null;
  in_use_source?: 'event' | 'ad_hoc' | null;
  in_use_purpose?: string | null;
  usage_session_id?: string | null;
  pickup_timestamp?: string | null;
  has_tow_hitch?: boolean;
}

interface FuelEntry {
  id: string;
  date: string;
  location: string;
  odometer_reading: number;
  fuel_type: string;
  liters: number;
  price_per_liter: number;
  total_cost: number;
  avg_consumption: number;
  distance_since_last: number;
  is_full_tank: boolean;
  notes: string;
  filled_by: string;
  employees: { name: string; surname: string } | null;
}

interface MaintenanceRecord {
  id: string;
  type: string;
  date: string;
  odometer_reading: number;
  title: string;
  description?: string;
  service_provider?: string;
  labor_cost?: number;
  parts_cost?: number;
  total_cost?: number;
  next_service_date?: string;
  next_service_mileage?: number;
  status?: string;
  notes?: string;
  valid_until?: string;
  performed_by?: { name: string; surname: string } | null;
  source: 'maintenance_records' | 'periodic_inspections' | 'oil_changes' | 'timing_belt_changes';
}

interface InsurancePolicy {
  id: string;
  type: string;
  insurance_company: string;
  policy_number: string;
  start_date: string;
  end_date: string;
  premium_amount: number;
  status: string;
  notes: string;
}

interface VehicleHandover {
  id: string;
  handover_type: 'pickup' | 'return';
  odometer_reading: number;
  timestamp: string;
  notes: string | null;
  event_name: string | null;
  event_date: string | null;
  event_location: string | null;
  driver_name: string;
  driver_email: string;
  usage_source?: 'event' | 'ad_hoc';
  usage_session_id?: string | null;
  purpose?: string | null;
}

export default function VehicleDetailPage() {
  const params = useParams();
  const router = useRouter();

  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const { canManageModule, isAdmin, employee } = useCurrentEmployee();
  const canManage = canManageModule('fleet');

  const vehicleId = params.id as string;
  const { data, isLoading, refetch } = useVehicleDetail(vehicleId);

  const [handoverModalOpen, setHandoverModalOpen] = useState(false);

  const vehicle = ((data as any)?.vehicle?.data ?? (data as any)?.vehicle ?? null) as Vehicle | null;

  const isAdHocUsage =
    Boolean(vehicle?.in_use) &&
    (vehicle?.in_use_source === 'ad_hoc' || !vehicle?.in_use_event_vehicle_id);
  const canEndCurrentUsage = Boolean(
    vehicle?.in_use &&
      (isAdHocUsage ? employee?.id === vehicle.in_use_driver_id : canManage),
  );

  const fuelEntries = (data as any)?.fuelEntries?.data ?? (data as any)?.fuelEntries ?? [];

  const insurancePolicies =
    (data as any)?.insurancePolicies?.data ?? (data as any)?.insurancePolicies ?? [];

  const vehicleAlerts = (data as any)?.vehicleAlerts?.data ?? (data as any)?.vehicleAlerts ?? [];

  const handoverHistory =
    (data as any)?.handoverHistory?.data ?? (data as any)?.handoverHistory ?? [];

  const grouped = (data as any)?.maintenanceRecords?.data ?? (data as any)?.maintenanceRecords;

  // grouped maintenance z hooka
  const maintenance = grouped?.maintenance ?? [];
  const inspections = grouped?.inspections ?? [];
  const oil = grouped?.oil ?? [];
  const timing = grouped?.timing ?? [];
  const repairs = grouped?.repairs ?? [];

  const getInspectionStatus = (inspection: any) => {
    if (inspection.passed === false || inspection.result === 'failed') return 'failed';
    if (!inspection.valid_until) return 'inactive';

    const validUntil = new Date(`${inspection.valid_until}T23:59:59`);
    return validUntil >= new Date() ? 'active' : 'expired';
  };

  // spłaszcz do jednej listy (tak jak renderujesz)
  const allMaintenance: MaintenanceRecord[] = [
    ...maintenance?.map((r: any) => ({ ...r, source: 'maintenance_records' as const })),
    ...inspections?.map((r: any) => ({
      id: r.id,
      type:
        r.inspection_type === 'technical_inspection' ? 'Przegląd techniczny' : 'Przegląd okresowy',
      date: r.inspection_date,
      odometer_reading: r.odometer_reading,
      title: `${r.inspection_type === 'technical_inspection' ? 'Przegląd techniczny' : 'Przegląd okresowy'} - ${r.passed ? 'Pozytywny' : 'Negatywny'}`,
      description: r.defects_noted || 'Brak uwag',
      service_provider: r.service_provider,
      labor_cost: 0,
      parts_cost: 0,
      total_cost: r.cost || 0,
      notes: r.notes,
      valid_until: r.valid_until,
      status: getInspectionStatus(r),
      performed_by: r.performed_by,
      source: 'periodic_inspections' as const,
    })),
    ...oil.map((r: any) => ({
      id: r.id,
      type: 'Wymiana oleju',
      date: r.change_date,
      odometer_reading: r.odometer_reading,
      title: 'Wymiana oleju i filtrów',
      description: `Następna wymiana: ${r.next_change_due_mileage} km lub ${r.next_change_due_date}`,
      service_provider: r.service_provider,
      labor_cost: r.labor_cost || 0,
      parts_cost: r.parts_cost || 0,
      total_cost: r.total_cost || 0,
      status: 'completed',
      notes: r.notes,
      source: 'oil_changes' as const,
    })),
    ...timing.map((r: any) => ({
      id: r.id,
      type: 'Wymiana rozrządu',
      date: r.change_date,
      odometer_reading: r.odometer_reading,
      title: 'Wymiana rozrządu',
      description: `Następna wymiana: ${r.next_change_due_mileage} km`,
      service_provider: r.service_provider,
      labor_cost: r.labor_cost || 0,
      parts_cost: r.parts_cost || 0,
      total_cost: r.total_cost || 0,
      status: 'completed',
      notes: r.notes,
      source: 'timing_belt_changes' as const,
    })),
    ...repairs.map((r: any) => ({
      id: r.id,
      type: r.type || 'Naprawa',
      date: r.date,
      odometer_reading: r.odometer_reading,
      title: r.title,
      description: r.description,
      service_provider: r.service_provider,
      labor_cost: r.labor_cost || 0,
      parts_cost: r.parts_cost || 0,
      total_cost: r.total_cost || 0,
      status: r.status,
      notes: r.notes,
      next_service_date: r.next_service_date,
      next_service_mileage: r.next_service_mileage,
      source: 'maintenance_records' as const,
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const [activeTab, setActiveTab] = useState<
    'overview' | 'fuel' | 'maintenance' | 'insurance' | 'documents' | 'gallery' | 'history' | 'timeline'
  >('overview');

  const [showMaintenanceModal, setShowMaintenanceModal] = useState(false);
  const [showInsuranceModal, setShowInsuranceModal] = useState(false);
  const [showFuelModal, setShowFuelModal] = useState(false);

  const formatDate = (date: string) => {
    if (!date) return '-';
    return new Date(date).toLocaleDateString('pl-PL');
  };

  const formatCurrency = (amount: number) => {
    if (!amount) return '-';
    return `${amount.toFixed(2)} zł`;
  };

  const getDaysUntil = (date: string) => {
    if (!date) return null;
    const days = Math.ceil((new Date(date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    return days;
  };

  const totalFuelCost = fuelEntries.reduce((sum, f) => sum + (f.total_cost || 0), 0);
  const totalMaintenanceCost = allMaintenance.reduce((sum, m) => sum + (m.total_cost || 0), 0);
  const totalInsuranceCost = insurancePolicies
    .filter((p) => p.status === 'active')
    .reduce((sum, i) => sum + (i.premium_amount || 0), 0);

  const avgConsumption =
    fuelEntries.filter((f) => f.avg_consumption).reduce((sum, f) => sum + f.avg_consumption, 0) /
    Math.max(fuelEntries.filter((f) => f.avg_consumption).length, 1);

  const getStatusBadge = (status: string, inUse: boolean = false) => {
    const base =
      'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 ' +
      'text-xs font-semibold tracking-wide ' +
      'bg-black/60 backdrop-blur-md ' +
      'ring-1 shadow-lg shadow-black/30';

    if (inUse) {
      return (
        <span className={`${base} border border-[#d3bb73]/40 text-[#f3e7b1] ring-[#d3bb73]/55`}>
          <Activity className="h-3.5 w-3.5" />W użytkowaniu
        </span>
      );
    }

    const statusConfig = {
      active: {
        label: 'Dostępny',
        class: 'text-green-300 ring-green-400/45 border border-green-400/25',
      },
      available: {
        label: 'Dostępny',
        class: 'text-green-300 ring-green-400/45 border border-green-400/25',
      },
      in_use: {
        label: 'W użytkowaniu',
        class: 'text-[#f3e7b1] ring-[#d3bb73]/55 border border-[#d3bb73]/40',
      },
      inactive: {
        label: 'Nieaktywny',
        class: 'text-gray-200 ring-gray-400/35 border border-gray-400/20',
      },
      in_service: {
        label: 'W serwisie',
        class: 'text-orange-300 ring-orange-400/45 border border-orange-400/25',
      },
      under_repair: {
        label: 'W naprawie',
        class: 'text-orange-300 ring-orange-400/45 border border-orange-400/25',
      },
      no_insurance: {
        label: 'Brak ważnego OC',
        class: 'text-red-300 ring-red-400/45 border border-red-400/25',
      },
      no_inspection: {
        label: 'Brak ważnego przeglądu',
        class: 'text-red-300 ring-red-400/45 border border-red-400/25',
      },
      sold: {
        label: 'Sprzedany',
        class: 'text-blue-300 ring-blue-400/45 border border-blue-400/25',
      },
      scrapped: {
        label: 'Złomowany',
        class: 'text-red-300 ring-red-400/45 border border-red-400/25',
      },
    };

    const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.inactive;
    return <span className={`${base} ${config.class}`}>{config.label}</span>;
  };

  const getMaintenanceStatusBadge = (status: string) => {
    const base =
      'inline-flex items-center whitespace-nowrap rounded-md border px-2.5 py-1 ' +
      'text-xs font-semibold tracking-wide ring-1';
    const statusConfig = {
      active: {
        label: 'Aktywny',
        class: 'border-green-400/25 text-green-300 ring-green-400/45',
      },
      completed: {
        label: 'Wykonany',
        class: 'border-green-400/25 text-green-300 ring-green-400/45',
      },
      scheduled: {
        label: 'Zaplanowany',
        class: 'border-blue-400/25 text-blue-300 ring-blue-400/45',
      },
      in_progress: {
        label: 'W trakcie',
        class: 'border-orange-400/25 text-orange-300 ring-orange-400/45',
      },
      cancelled: {
        label: 'Anulowany',
        class: 'border-gray-400/20 text-gray-300 ring-gray-400/35',
      },
      expired: {
        label: 'Po terminie',
        class: 'border-red-400/25 text-red-300 ring-red-400/45',
      },
      failed: {
        label: 'Negatywny',
        class: 'border-red-400/25 text-red-300 ring-red-400/45',
      },
      inactive: {
        label: 'Brak ważności',
        class: 'border-gray-400/20 text-gray-300 ring-gray-400/35',
      },
    };

    const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.inactive;
    return <span className={`${base} ${config.class}`}>{config.label}</span>;
  };

  const handleDeleteMaintenanceRecord = async (record: MaintenanceRecord) => {
    const confirmed = await showConfirm(
      'Czy na pewno chcesz usunąć ten wpis serwisowy?',
      'Tej operacji nie można cofnąć.',
    );
    if (!confirmed) return;

    try {
      const { error } = await supabase.from(record.source).delete().eq('id', record.id);
      if (error) throw error;

      showSnackbar('Wpis serwisowy został usunięty', 'success');
      refetch();
    } catch (error) {
      console.error('Error deleting maintenance record:', error);
      showSnackbar('Błąd podczas usuwania wpisu', 'error');
    }
  };

  const handleDeleteInsurance = async (policy: InsurancePolicy) => {
    const confirmed = await showConfirm(
      'Czy na pewno chcesz usunąć to ubezpieczenie?',
      'Tej operacji nie można cofnąć.',
    );
    if (!confirmed) return;

    try {
      const { error } = await supabase.from('insurance_policies').delete().eq('id', policy.id);
      if (error) throw error;

      showSnackbar('Ubezpieczenie zostało usunięte', 'success');
      refetch();
    } catch (error) {
      console.error('Error deleting insurance:', error);
      showSnackbar('Błąd podczas usuwania ubezpieczenia', 'error');
    }
  };

  const handleEndUsage = async () => {
    if (!vehicle?.in_use || !vehicle.in_use_driver_id) {
      return showSnackbar('Nie znaleziono aktywnego użytkowania pojazdu', 'error');
    }

    if (isAdHocUsage && employee?.id !== vehicle.in_use_driver_id) {
      return showSnackbar('Pojazd może zdać osoba, która go odebrała', 'error');
    }

    if (!isAdHocUsage && !vehicle.in_use_event_vehicle_id) {
      return showSnackbar('Nie znaleziono aktywnego przypisania pojazdu do eventu', 'error');
    }
    setHandoverModalOpen(true);
  };

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-[#d3bb73]" />
      </div>
    );
  }

  if (!vehicle) {
    return (
      <div className="p-6">
        <div className="text-center">
          <Car className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
          <p className="text-lg text-[#e5e4e2]/60">Nie znaleziono pojazdu</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-6 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col items-stretch gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <button
            onClick={() => router.push('/crm/fleet')}
            className="mb-4 flex items-center gap-2 text-[#e5e4e2]/60 hover:text-[#e5e4e2]"
          >
            <ArrowLeft className="h-4 w-4" />
            Powrót do listy
          </button>

          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <h1 className="min-w-0 break-words text-2xl font-bold text-[#e5e4e2] sm:text-3xl">
              {vehicle.name}
            </h1>
            {getStatusBadge(vehicle.status, vehicle.in_use || false)}
          </div>

          <p className="mt-1 text-[#e5e4e2]/60">
            {vehicle.brand} {vehicle.model} {vehicle.year && `(${vehicle.year})`}
          </p>

          {vehicle.in_use && vehicle.in_use_by && (
            <div className="mt-2 flex flex-col items-start gap-3 rounded-lg border border-[#d3bb73]/30 bg-[#d3bb73]/10 p-3 sm:flex-row sm:items-center">
              <div className="flex-1">
                <p className="flex items-center gap-2 text-sm text-[#d3bb73]">
                  <User className="h-4 w-4" />
                  Użytkowany przez: {vehicle.in_use_by}
                  {vehicle.in_use_event && (
                    <span className="text-[#e5e4e2]/60">
                      {' • '}
                      {vehicle.in_use_event_id ? (
                        <button
                          onClick={() => router.push(`/crm/events/${vehicle.in_use_event_id}`)}
                          className="hover:underline"
                        >
                          {vehicle.in_use_event}
                        </button>
                      ) : (
                        vehicle.in_use_event
                      )}
                    </span>
                  )}
                </p>

                {vehicle.pickup_timestamp && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-[#e5e4e2]/60">
                    <Clock className="h-3 w-3" />
                    Odbiór: {new Date(vehicle.pickup_timestamp).toLocaleString('pl-PL')}
                  </p>
                )}
              </div>

              {canEndCurrentUsage && (
                <button
                  onClick={handleEndUsage}
                  className="flex items-center gap-2 rounded-lg bg-red-500/20 px-3 py-2 text-sm font-medium text-red-400 transition-colors hover:bg-red-500/30"
                  title="Zakończ użytkowanie pojazdu"
                >
                  <X className="h-4 w-4" />
                  Zakończ użytkowanie
                </button>
              )}
            </div>
          )}
        </div>

        {canManage && (
          <button
            onClick={() => router.push(`/crm/fleet/${vehicleId}/edit`)}
            className="flex self-start items-center gap-2 rounded-lg bg-[#d3bb73] px-5 py-2.5 font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90 sm:px-6 sm:py-3"
          >
            <Edit className="h-5 w-5" />
            Edytuj
          </button>
        )}
      </div>

      {/* Alerty */}
      {vehicleAlerts.length > 0 && (
        <div className="space-y-2">
          {vehicleAlerts.map((alert: any) => (
            <div
              key={alert.id}
              className={`flex items-center gap-3 rounded-lg border p-4 ${
                alert.is_blocking
                  ? 'border-red-500/20 bg-red-500/10'
                  : 'border-orange-500/20 bg-orange-500/10'
              }`}
            >
              {alert.alert_type === 'insurance' ? (
                <Shield
                  className={`h-5 w-5 flex-shrink-0 ${alert.is_blocking ? 'text-red-400' : 'text-orange-400'}`}
                />
              ) : (
                <AlertTriangle
                  className={`h-5 w-5 flex-shrink-0 ${alert.is_blocking ? 'text-red-400' : 'text-orange-400'}`}
                />
              )}
              <div className="flex-1">
                <p className={alert.is_blocking ? 'font-medium text-red-400' : 'font-medium text-orange-400'}>
                  {alert.title}
                </p>
                <p className="text-sm text-[#e5e4e2]/80">{alert.message}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Statystyki */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        {vehicle.vehicle_type !== 'trailer' && (
          <>
            <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm text-[#e5e4e2]/60">Przebieg</span>
                <Gauge className="h-5 w-5 text-[#d3bb73]" />
              </div>
              <div className="text-2xl font-bold text-[#e5e4e2]">
                {vehicle.current_mileage?.toLocaleString()} km
              </div>
            </div>

            <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm text-[#e5e4e2]/60">Śr. zużycie</span>
                <Activity className="h-5 w-5 text-[#d3bb73]" />
              </div>
              <div className="text-2xl font-bold text-[#e5e4e2]">
                {avgConsumption > 0 ? `${avgConsumption.toFixed(1)} l/100km` : '-'}
              </div>
            </div>

            <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm text-[#e5e4e2]/60">Koszt paliwa</span>
                <Fuel className="h-5 w-5 text-[#d3bb73]" />
              </div>
              <div className="text-2xl font-bold text-[#e5e4e2]">
                {(totalFuelCost / 1000).toFixed(1)}k zł
              </div>
            </div>
          </>
        )}

        <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm text-[#e5e4e2]/60">Koszt serwisu</span>
            <Wrench className="h-5 w-5 text-[#d3bb73]" />
          </div>
          <div className="text-2xl font-bold text-[#e5e4e2]">
            {(totalMaintenanceCost / 1000).toFixed(1)}k zł
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="-mx-4 min-w-0 overflow-hidden border-b border-[#d3bb73]/10 sm:mx-0">
        <div className="flex snap-x snap-mandatory gap-1 overflow-x-auto overscroll-x-contain scroll-smooth px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-0">
          {[
            { id: 'overview', label: 'Informacje', icon: Car },
            { id: 'timeline', label: 'Timeline', icon: TrendingUp },
            ...(vehicle.vehicle_type !== 'trailer'
              ? [{ id: 'fuel', label: 'Tankowania', icon: Fuel }]
              : []),
            { id: 'maintenance', label: 'Serwis i naprawy', icon: Wrench },
            { id: 'insurance', label: 'Ubezpieczenia', icon: Shield },
            { id: 'documents', label: 'Dokumenty', icon: FileText },
            { id: 'history', label: 'Historia użytkowania', icon: Clock },
            { id: 'gallery', label: 'Galeria', icon: ImageIcon },
          ].map((tab) => (
            <button data-crm-tab-active={activeTab === tab.id}
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex shrink-0 snap-start items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 transition-colors ${
                activeTab === tab.id
                  ? 'border-[#d3bb73] text-[#d3bb73]'
                  : 'border-transparent text-[#e5e4e2]/60 hover:text-[#e5e4e2]'
              }`}
            >
              <tab.icon className="h-4 w-4" />
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      <div>
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
              <h2 className="mb-4 text-xl font-semibold text-[#e5e4e2]">Dane podstawowe</h2>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <span className="text-sm text-[#e5e4e2]/60">Marka i model</span>
                  <p className="font-medium text-[#e5e4e2]">
                    {vehicle.brand} {vehicle.model}
                  </p>
                </div>

                <div>
                  <span className="text-sm text-[#e5e4e2]/60">Rok produkcji</span>
                  <p className="font-medium text-[#e5e4e2]">{vehicle.year || '-'}</p>
                </div>

                <div>
                  <span className="text-sm text-[#e5e4e2]/60">Numer rejestracyjny</span>
                  <p className="font-medium text-[#e5e4e2]">{vehicle.registration_number || '-'}</p>
                </div>

                <div>
                  <span className="text-sm text-[#e5e4e2]/60">VIN</span>
                  <p className="font-medium text-[#e5e4e2]">{vehicle.vin || '-'}</p>
                </div>

                <div>
                  <span className="text-sm text-[#e5e4e2]/60">Kolor</span>
                  <p className="font-medium text-[#e5e4e2]">{vehicle.color || '-'}</p>
                </div>

                <div>
                  <span className="text-sm text-[#e5e4e2]/60">Kategoria</span>
                  <div className="mt-1"><SystemBadge value={vehicle.category} domain="vehicle" preserveCustom /></div>
                </div>

                {vehicle.vehicle_type !== 'trailer' && (
                  <>
                    <div>
                      <span className="text-sm text-[#e5e4e2]/60">Typ paliwa</span>
                      <div className="mt-1"><SystemBadge value={vehicle.fuel_type} domain="fuel" preserveCustom /></div>
                    </div>

                    <div>
                      <span className="text-sm text-[#e5e4e2]/60">
                        {vehicle.fuel_type === 'elektryczny' ? 'Zużycie energii do kalkulacji' : 'Średnie spalanie do kalkulacji'}
                      </span>
                      <p className="font-medium text-[#e5e4e2]">{vehicle.average_fuel_consumption != null
                        ? `${Number(vehicle.average_fuel_consumption).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} ${vehicle.fuel_type === 'elektryczny' ? 'kWh/100 km' : 'l/100 km'}`
                        : 'Nie podano'}</p>
                    </div>

                    {vehicle.fuel_type === 'elektryczny' && <div>
                      <span className="text-sm text-[#e5e4e2]/60">Cena prądu do kalkulacji</span>
                      <p className="font-medium text-[#e5e4e2]">{vehicle.energy_price_per_kwh != null
                        ? `${Number(vehicle.energy_price_per_kwh).toLocaleString('pl-PL', { maximumFractionDigits: 4 })} zł/kWh`
                        : 'Nie podano'}</p>
                    </div>}

                    <div>
                      <span className="text-sm text-[#e5e4e2]/60">Skrzynia biegów</span>
                      <div className="mt-1"><SystemBadge value={vehicle.transmission} domain="transmission" preserveCustom /></div>
                    </div>

                    <div>
                      <span className="text-sm text-[#e5e4e2]/60">Moc</span>
                      <p className="font-medium text-[#e5e4e2]">
                        {vehicle.power_hp ? `${vehicle.power_hp} KM` : '-'}
                      </p>
                    </div>

                    <div>
                      <span className="text-sm text-[#e5e4e2]/60">Pojemność silnika</span>
                      <p className="font-medium text-[#e5e4e2]">
                        {vehicle.engine_capacity ? `${vehicle.engine_capacity} cm³` : '-'}
                      </p>
                    </div>
                  </>
                )}

                <div>
                  <span className="text-sm text-[#e5e4e2]/60">Typ własności</span>
                  <div className="mt-1"><SystemBadge value={vehicle.ownership_type} domain="ownership" preserveCustom /></div>
                </div>

                <div>
                  <span className="text-sm text-[#e5e4e2]/60">Data zakupu</span>
                  <p className="font-medium text-[#e5e4e2]">{formatDate(vehicle.purchase_date)}</p>
                </div>
                <div>
                  <span className="text-sm text-[#e5e4e2]/60">Posiada Hak</span>
                  <p className="font-medium text-[#e5e4e2]">{vehicle.has_tow_hitch ? 'Tak' : 'Nie'}</p>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
              <VehicleAttributesPanel vehicleId={vehicleId} canEdit={canManage} />
            </div>

            <VehicleLicenseRequirementsPanel vehicleId={vehicleId} canEdit={canManage} />

            {(vehicle.description || vehicle.notes) && (
              <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
                <h2 className="mb-4 text-xl font-semibold text-[#e5e4e2]">Dodatkowe informacje</h2>

                {vehicle.description && (
                  <div className="mb-4">
                    <span className="text-sm text-[#e5e4e2]/60">Opis</span>
                    <p className="mt-1 text-[#e5e4e2]">{vehicle.description}</p>
                  </div>
                )}

                {vehicle.notes && (
                  <div>
                    <span className="text-sm text-[#e5e4e2]/60">Notatki</span>
                    <p className="mt-1 text-[#e5e4e2]">{vehicle.notes}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'fuel' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold text-[#e5e4e2]">Historia tankowań</h2>

              {canManage && (
                <button
                  onClick={() => setShowFuelModal(true)}
                  className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90"
                >
                  <Plus className="h-4 w-4" />
                  Dodaj tankowanie
                </button>
              )}
            </div>

            {fuelEntries.length === 0 ? (
              <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-12 text-center">
                <Fuel className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
                <p className="text-[#e5e4e2]/60">Brak wpisów tankowania</p>
              </div>
            ) : (
              <div className="space-y-3">
                {fuelEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="mb-2 flex items-center gap-3">
                          <Calendar className="h-4 w-4 text-[#d3bb73]" />
                          <span className="font-medium text-[#e5e4e2]">
                            {formatDate(entry.date)}
                          </span>

                          {entry.is_full_tank && (
                            <span className="rounded bg-green-500/20 px-2 py-0.5 text-xs text-green-400">
                              Pełny bak
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
                          <div>
                            <span className="text-[#e5e4e2]/60">Stacja</span>
                            <p className="text-[#e5e4e2]">{entry.location || '-'}</p>
                          </div>

                          <div>
                            <span className="text-[#e5e4e2]/60">Przebieg</span>
                            <p className="text-[#e5e4e2]">
                              {entry.odometer_reading?.toLocaleString()} km
                            </p>
                          </div>

                          <div>
                            <span className="text-[#e5e4e2]/60">Litry</span>
                            <p className="text-[#e5e4e2]">{entry.liters?.toFixed(2)} l</p>
                          </div>

                          <div>
                            <span className="text-[#e5e4e2]/60">Koszt</span>
                            <p className="font-medium text-[#e5e4e2]">
                              {formatCurrency(entry.total_cost)}
                            </p>
                          </div>
                        </div>

                        {entry.avg_consumption && (
                          <div className="mt-2 flex items-center gap-2 text-sm">
                            <Activity className="h-4 w-4 text-[#d3bb73]" />
                            <span className="text-[#e5e4e2]/60">Średnie zużycie:</span>
                            <span className="font-medium text-[#d3bb73]">
                              {entry.avg_consumption.toFixed(1)} l/100km
                            </span>
                            {entry.distance_since_last && (
                              <span className="text-[#e5e4e2]/40">
                                ({entry.distance_since_last} km)
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'maintenance' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold text-[#e5e4e2]">Historia serwisu i napraw</h2>

              {canManage && (
                <button
                  onClick={() => setShowMaintenanceModal(true)}
                  className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90"
                >
                  <Plus className="h-4 w-4" />
                  Dodaj wpis serwisowy
                </button>
              )}
            </div>

            {allMaintenance.length === 0 ? (
              <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-12 text-center">
                <Wrench className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
                <p className="text-[#e5e4e2]/60">Brak wpisów serwisowych</p>
              </div>
            ) : (
              <div className="space-y-3">
                {allMaintenance.map((record) => (
                  <div
                    key={record.id}
                    className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-4"
                  >
                    <div className="mb-3 flex items-start justify-between">
                      <div className="flex-1">
                        <div className="mb-2 flex items-center gap-3">
                          <h3 className="font-medium text-[#e5e4e2]">{record.title}</h3>
                          {getMaintenanceStatusBadge(record.status || '')}
                        </div>

                        <div className="flex items-center gap-4 text-sm text-[#e5e4e2]/60">
                          <span className="flex items-center gap-1">
                            <Calendar className="h-4 w-4" />
                            {formatDate(record.date)}
                          </span>

                          <span className="flex items-center gap-1">
                            <Gauge className="h-4 w-4" />
                            {record.odometer_reading?.toLocaleString()} km
                          </span>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <div className="text-right">
                          <div className="text-lg font-medium text-[#d3bb73]">
                            {formatCurrency(record.total_cost || 0)}
                          </div>
                          <div className="text-xs text-[#e5e4e2]/60">
                            Robocizna: {formatCurrency(record.labor_cost || 0)}
                          </div>
                          <div className="text-xs text-[#e5e4e2]/60">
                            Części: {formatCurrency(record.parts_cost || 0)}
                          </div>
                        </div>

                        {isAdmin && (
                          <button
                            onClick={() => handleDeleteMaintenanceRecord(record)}
                            className="rounded-lg p-2 text-red-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
                            title="Usuń wpis"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {record.description && (
                      <p className="mb-2 text-sm text-[#e5e4e2]/80">{record.description}</p>
                    )}

                    {record.service_provider && (
                      <div className="text-sm text-[#e5e4e2]/60">
                        Warsztat: {record.service_provider}
                      </div>
                    )}

                    {record.next_service_date && (
                      <div className="mt-3 flex items-center gap-2 border-t border-[#d3bb73]/10 pt-3 text-sm">
                        <Clock className="h-4 w-4 text-orange-400" />
                        <span className="text-[#e5e4e2]/60">Następny serwis:</span>
                        <span className="font-medium text-[#e5e4e2]">
                          {formatDate(record.next_service_date)}
                        </span>
                        {record.next_service_mileage && (
                          <span className="text-[#e5e4e2]/60">
                            lub przy {record.next_service_mileage?.toLocaleString()} km
                          </span>
                        )}
                      </div>
                    )}

                    {record.source === 'periodic_inspections' && record.valid_until && (
                      <div className="mt-3 flex items-center gap-2 border-t border-[#d3bb73]/10 pt-3 text-sm">
                        <Calendar className="h-4 w-4 text-green-400" />
                        <span className="text-[#e5e4e2]/60">Przegląd ważny do:</span>
                        <span className="font-medium text-[#e5e4e2]">
                          {formatDate(record.valid_until)}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'insurance' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold text-[#e5e4e2]">Ubezpieczenia</h2>

              {canManage && (
                <button
                  onClick={() => setShowInsuranceModal(true)}
                  className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90"
                >
                  <Plus className="h-4 w-4" />
                  Dodaj ubezpieczenie
                </button>
              )}
            </div>

            {insurancePolicies.length === 0 ? (
              <div className="rounded-lg border border-[#d3bb73]/10 bg-[#1c1f33] p-12 text-center">
                <Shield className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
                <p className="text-[#e5e4e2]/60">Brak polis ubezpieczeniowych</p>
              </div>
            ) : (
              <div className="space-y-3">
                {insurancePolicies.map((policy) => {
                  const daysUntilExpiry = getDaysUntil(policy.end_date);
                  const isExpiringSoon =
                    daysUntilExpiry && daysUntilExpiry > 0 && daysUntilExpiry <= 60;

                  return (
                    <div
                      key={policy.id}
                      className={`rounded-lg border bg-[#1c1f33] p-4 ${
                        isExpiringSoon ? 'border-red-500/30 bg-red-500/5' : 'border-[#d3bb73]/10'
                      }`}
                    >
                      <div className="mb-3 flex items-start justify-between">
                        <div className="flex-1">
                          <div className="mb-2 flex items-center gap-3">
                            <h3 className="font-medium uppercase text-[#e5e4e2]">{policy.type === 'oc_ac' ? 'OC + AC' : policy.type}</h3>
                            {getStatusBadge(policy.status)}
                            {isExpiringSoon && (
                              <span className="flex items-center gap-1 rounded bg-red-500/20 px-2 py-0.5 text-xs text-red-400">
                                <AlertTriangle className="h-3 w-3" />
                                Wygasa za {daysUntilExpiry} dni
                              </span>
                            )}
                          </div>

                          <div className="mb-1 text-sm text-[#e5e4e2]/80">
                            {policy.insurance_company}
                          </div>
                          <div className="text-sm text-[#e5e4e2]/60">
                            Polisa: {policy.policy_number}
                          </div>
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="text-right">
                            <div className="text-lg font-medium text-[#d3bb73]">
                              {formatCurrency(policy.premium_amount)}
                            </div>
                            <div className="text-xs text-[#e5e4e2]/60">składka roczna</div>
                          </div>

                          {isAdmin && (
                            <button
                              onClick={() => handleDeleteInsurance(policy)}
                              className="rounded-lg p-2 text-red-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
                              title="Usuń ubezpieczenie"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-6 text-sm">
                        <div>
                          <span className="text-[#e5e4e2]/60">Początek:</span>
                          <span className="ml-2 text-[#e5e4e2]">
                            {formatDate(policy.start_date)}
                          </span>
                        </div>

                        <div>
                          <span className="text-[#e5e4e2]/60">Koniec:</span>
                          <span className="ml-2 text-[#e5e4e2]">{formatDate(policy.end_date)}</span>
                        </div>
                      </div>

                      {policy.notes && (
                        <div className="mt-2 text-sm text-[#e5e4e2]/80">{policy.notes}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'history' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] p-6">
              <h3 className="mb-4 text-lg font-semibold text-[#e5e4e2]">
                Historia odbiorów i zdań pojazdu
              </h3>

              {handoverHistory.length === 0 ? (
                <div className="py-12 text-center">
                  <Clock className="mx-auto mb-3 h-12 w-12 text-[#e5e4e2]/20" />
                  <p className="text-[#e5e4e2]/60">Brak historii użytkowania pojazdu</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {handoverHistory.map((handover) => (
                    <div
                      key={handover.id}
                      className="rounded-lg border border-[#d3bb73]/10 bg-[#0f1119] p-4"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="mb-2 flex items-center gap-3">
                            <span
                              className={`rounded px-2 py-1 text-xs font-medium ${
                                handover.handover_type === 'pickup'
                                  ? 'bg-blue-500/20 text-blue-400'
                                  : 'bg-green-500/20 text-green-400'
                              }`}
                            >
                              {handover.handover_type === 'pickup' ? 'Odbiór' : 'Zdanie'}
                            </span>
                            {handover.usage_source === 'ad_hoc' && (
                              <span className="rounded bg-[#d3bb73]/15 px-2 py-1 text-xs font-medium text-[#d3bb73]">
                                Wyjazd doraźny
                              </span>
                            )}
                            <span className="font-medium text-[#e5e4e2]">
                              {handover.odometer_reading.toLocaleString('pl-PL')} km
                            </span>
                          </div>

                          <div className="space-y-1 text-sm">
                            <div className="flex items-center gap-2 text-[#e5e4e2]/80">
                              <User className="h-4 w-4 text-[#d3bb73]" />
                              <span>{handover.driver_name}</span>
                            </div>

                            <div className="flex items-center gap-2 text-[#e5e4e2]/80">
                              <Calendar className="h-4 w-4 text-[#d3bb73]" />
                              <span>{formatDate(handover.timestamp)}</span>
                              <span className="text-[#e5e4e2]/60">
                                {new Date(handover.timestamp).toLocaleTimeString('pl-PL', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>

                            {handover.usage_source === 'ad_hoc' ? (
                              <div className="flex items-center gap-2 text-[#e5e4e2]/80">
                                <Navigation className="h-4 w-4 text-[#d3bb73]" />
                                <span>Cel: {handover.purpose || 'Wyjazd służbowy'}</span>
                              </div>
                            ) : handover.event_name ? (
                              <div className="flex items-center gap-2 text-[#e5e4e2]/80">
                                <Activity className="h-4 w-4 text-[#d3bb73]" />
                                <span>{handover.event_name}</span>
                              </div>
                            ) : null}

                            {handover.event_location && (
                              <div className="flex items-center gap-2 text-[#e5e4e2]/60">
                                <MapPin className="h-4 w-4 text-[#d3bb73]/60" />
                                <span>{handover.event_location}</span>
                              </div>
                            )}

                            {handover.notes && (
                              <div className="mt-2 border-t border-[#d3bb73]/10 pt-2">
                                <p className="text-sm text-[#e5e4e2]/70">{handover.notes}</p>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'timeline' && (
          <div className="space-y-4">
            <VehicleSingleTimeline vehicleId={vehicleId} />
          </div>
        )}

        {activeTab === 'documents' && <VehicleDocumentsPanel vehicleId={vehicleId} canManage={canManage} />}

        {activeTab === 'gallery' && (
          <div className="space-y-4">
            <VehicleGallery vehicleId={vehicleId} canManage={canManage} />
          </div>
        )}
      </div>

      {/* Modals */}
      {showFuelModal && vehicle && (
        <AddFuelEntryModal
          vehicleId={vehicleId}
          vehicleName={vehicle.name}
          currentMileage={vehicle.current_mileage}
          onClose={() => setShowFuelModal(false)}
          onSuccess={refetch}
        />
      )}

      {showMaintenanceModal && vehicle && (
        <AddMaintenanceModal
          vehicleId={vehicleId}
          vehicleName={vehicle.name}
          currentMileage={vehicle.current_mileage}
          onClose={() => setShowMaintenanceModal(false)}
          onSuccess={refetch}
        />
      )}

      {showInsuranceModal && vehicle && (
        <AddInsuranceModal
          vehicleId={vehicleId}
          vehicleName={vehicle.name}
          onClose={() => setShowInsuranceModal(false)}
          onSuccess={refetch}
        />
      )}

      {handoverModalOpen && (
        <VehicleHandoverModal
          vehicle={{
            id: vehicle.in_use_event_vehicle_id ?? null, // ← event_vehicles.id albo null dla wyjazdu doraźnego
            vehicle_id: vehicle.id, // ← vehicles.id
            is_in_use: vehicle.in_use,
            pickup_timestamp: vehicle.pickup_timestamp,
            return_timestamp: null,
            usage_source: isAdHocUsage ? 'ad_hoc' : 'event',
            purpose: vehicle.in_use_purpose,
            vehicles: {
              name: vehicle.name,
              registration_number: vehicle.registration_number,
            },
          }}
          onClose={() => setHandoverModalOpen(false)}
          onSuccess={() => {
            setHandoverModalOpen(false);
            refetch(); // odśwież detail
          }}
        />
      )}
    </div>
  );
}
