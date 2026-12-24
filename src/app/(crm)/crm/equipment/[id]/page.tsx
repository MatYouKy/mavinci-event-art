'use client';

import { useMemo, useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { ArrowLeft, CreditCard as Edit, Save, X, Trash2, Package } from 'lucide-react';

import { uploadImage } from '@/lib/storage';
import { useDialog } from '@/contexts/DialogContext';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import { supabase } from '@/lib/supabase/browser';

import ResponsiveActionBar from '@/components/crm/ResponsiveActionBar';
import EquipmentGallery from '@/components/crm/EquipmentGallery';

import { DetailsTab } from '@/components/crm/equipment/tabs/DetailsTab';
import { HistoryTab } from '@/components/crm/equipment/tabs/HistoryTab';
import { PurchaseTab } from '@/components/crm/equipment/tabs/PurchaseTab';
import { TabCarousel } from '@/components/crm/equipment/TabCarousel';
import { TechnicalTab } from '@/components/crm/equipment/tabs/TechnicalTab';
import { UnitsTab } from '@/components/crm/equipment/tabs/UnitTabs';
import { ComponentsTab } from '@/components/crm/equipment/tabs/ComponentsTab';

import {
  useGetEquipmentDetailsQuery,
  useGetUnitsByEquipmentQuery,
  useGetConnectorTypesQuery,
  useGetStorageLocationsQuery,
  useGetEquipmentCategoriesQuery,
  useUpdateEquipmentItemMutation,
  useDeleteEquipmentMutation,
  useGetEquipmentEditHistoryQuery,
} from '../store/equipmentApi';

import {
  addEquipmentComponent,
  deleteEquipmentComponent,
  deleteEquipmentUnit,
  duplicateEquipmentUnit,
  fetchUnitEvents,
  logEquipmentEdit,
  upsertEquipmentUnit,
  addUnitEvent,
  setCableQuantity,
  normalizePowerSpecs,
  defaultPowerSpecs,
} from '@/store/slices/equipmentSlice';

import { useAppDispatch } from '@/store/hooks';
import { equipmentApi } from '../store/equipmentApi';

import { EquipmentTabsCarouselType } from '../types/equipment.types';
import { FilesTab } from '@/components/crm/equipment/tabs/FilesTab';
import { VisualTab } from '@/components/crm/equipment/tabs/VisualTab';
import { FixtureLibraryTab } from '@/components/crm/equipment/tabs/FixtureLibraryTab';

/* ----------------------------- helpers ----------------------------- */
const normalizeUuid = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() && v !== 'undefined' ? v : null;

const toFloat = (v: any): number | null => (v === '' || v == null ? null : parseFloat(v));
const toInt = (v: any): number | null => (v === '' || v == null ? null : parseInt(v, 10));

const removeUndefined = <T extends Record<string, any>>(obj: T): T =>
  Object.fromEntries(Object.entries(obj).filter(([, val]) => val !== undefined)) as T;

/** ======================================================================
 *  PAGE
 *  ====================================================================== */
export default function EquipmentDetailPage() {
  const router = useRouter();
  const params = useParams();
  const equipmentId = Array.isArray(params.id) ? params.id[0] : (params.id as string);

  const dispatch = useAppDispatch();
  const { showConfirm } = useDialog();
  const { showSnackbar } = useSnackbar();
  const { canManageModule, currentEmployee } = useCurrentEmployee();
  const canEdit = canManageModule('equipment');

  // dictionaries
  const { data: warehouseCategories = [] } = useGetEquipmentCategoriesQuery();
  const { data: connectorTypes = [] } = useGetConnectorTypesQuery();
  const { data: storageLocations = [] } = useGetStorageLocationsQuery();

  // data
  const {
    data: equipment,
    isFetching: eqLoading,
    isError: eqError,
    refetch: refetchEquipment,
  } = useGetEquipmentDetailsQuery(equipmentId, {
    skip: !equipmentId,
    refetchOnMountOrArgChange: true,
  });

  const {
    data: units = [],
    isFetching: unitsLoading,
    refetch: refetchUnits,
  } = useGetUnitsByEquipmentQuery(equipmentId, {
    skip: !equipmentId,
    refetchOnMountOrArgChange: true,
  });

  const { data: editHistory = [], isFetching: historyLoading } = useGetEquipmentEditHistoryQuery(
    equipmentId,
    {
      skip: !equipmentId,
      refetchOnMountOrArgChange: true,
      pollingInterval: 5000,
    },
  );

  // RTK Query mutations
  const [updateEquipmentMutation] = useUpdateEquipmentItemMutation();
  const [deleteEquipmentMutation] = useDeleteEquipmentMutation();

  const handlePowerSpecsChange = (
    field: keyof typeof defaultPowerSpecs,
    value: string | number | null,
  ) => {
    setEditForm((prev: any) => ({
      ...prev,
      power_specs: {
        ...normalizePowerSpecs(prev.power_specs),
        [field]: value,
      },
    }));
  };

  // Realtime subscription for edit history
  useEffect(() => {
    if (!equipmentId) return;

    const channel = supabase
      .channel(`equipment_history_${equipmentId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'equipment_edit_history',
          filter: `equipment_id=eq.${equipmentId}`,
        },
        () => {
          dispatch(equipmentApi.util.invalidateTags([{ type: 'Equipment', id: equipmentId }]));
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [equipmentId, dispatch]);

  const loading = eqLoading || unitsLoading;

  const unitsCount = equipment?.cable_specs ? equipment.cable_stock_quantity || 0 : units.length;

  const stock = useMemo(() => equipment?.equipment_stock?.[0] ?? null, [equipment]);
  const availableUnits = units.filter((u) => u.status === 'available').length;
  const totalUnits = units.length;

  // flags from the equipment’s category special_properties
  const categoryFlags: Record<string, boolean> = useMemo(() => {
    const props = equipment?.warehouse_categories?.special_properties ?? [];
    return Object.fromEntries(
      (props as { name: string; value: boolean }[]).map((p) => [p.name, !!p.value]),
    );
  }, [equipment?.warehouse_categories?.special_properties]);

  // ui state
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<EquipmentTabsCarouselType>('details');
  // Link z okna komponentów w evencie (`?tab=components`) — od razu zakładka „Komponenty”.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') === 'components') setActiveTab('components');
  }, []);

  // edit form
  const [editForm, setEditForm] = useState<any>({});
  const handleEdit = () => {
    if (!equipment) return;
    setEditForm({
      ...equipment,
      dimensions_length: equipment?.dimensions_cm?.length ?? '',
      dimensions_width: equipment?.dimensions_cm?.width ?? '',
      dimensions_height: equipment?.dimensions_cm?.height ?? '',
      cable_length_meters: equipment?.cable_specs?.length_meters ?? '',
      cable_connector_in: equipment?.cable_specs?.connector_in ?? '',
      cable_connector_out: equipment?.cable_specs?.connector_out ?? '',
      warehouse_category_id: equipment?.warehouse_category_id ?? '',
      storage_location_id: equipment?.storage_location_id ?? '',
      power_specs: normalizePowerSpecs(equipment?.power_specs),
    });
    setIsEditing(true);
  };
  const handleCancelEdit = () => setIsEditing(false);

  // audit log
  const logChange = async (fieldName: string, oldValue: any, newValue: any) => {
    if (!currentEmployee) return;
    if (oldValue === newValue) return;
    await dispatch(
      logEquipmentEdit({
        equipment_id: equipmentId,
        employee_id: currentEmployee.id,
        field_name: fieldName,
        old_value: oldValue != null ? String(oldValue) : null,
        new_value: newValue != null ? String(newValue) : null,
        change_type: 'update',
      }),
    );
  };

  // save
  const handleSave = async () => {
    if (!equipment) return;
    setSaving(true);
    try {
      const dimensions =
        editForm.dimensions_length || editForm.dimensions_width || editForm.dimensions_height
          ? {
              length: toFloat(editForm.dimensions_length),
              width: toFloat(editForm.dimensions_width),
              height: toFloat(editForm.dimensions_height),
            }
          : null;

      const cableSpecs =
        editForm.cable_length_meters || editForm.cable_connector_in || editForm.cable_connector_out
          ? {
              length_meters: toFloat(editForm.cable_length_meters),
              connector_in: editForm.cable_connector_in || null,
              connector_out: editForm.cable_connector_out || null,
            }
          : null;

      const powerSpecs = normalizePowerSpecs({
        power_watts: toFloat(editForm.power_specs?.power_watts),
        current_amps: toFloat(editForm.power_specs?.current_amps),
        voltage_volts: toFloat(editForm.power_specs?.voltage_volts),
        power_phase: editForm.power_specs?.power_phase || 'single_phase',
        input_connector_type_id: normalizeUuid(editForm.power_specs?.input_connector_type_id),
        output_connector_type_id: normalizeUuid(editForm.power_specs?.output_connector_type_id),
        power_notes: editForm.power_specs?.power_notes || null,
      });

      const hasPreCheckColumns = Boolean(equipment && 'requires_pre_check' in equipment);
      const payload = removeUndefined({
        name: editForm.name,
        warehouse_category_id: normalizeUuid(editForm.warehouse_category_id),
        storage_location_id: normalizeUuid(editForm.storage_location_id),
        brand: editForm.brand || null,
        model: editForm.model || null,
        description: editForm.description || null,
        thumbnail_url: editForm.thumbnail_url || null,
        user_manual_url: editForm.user_manual_url || null,
        weight_kg: toFloat(editForm.weight_kg),
        cable_specs: cableSpecs,
        cable_stock_quantity: toInt(editForm.cable_stock_quantity),
        dimensions_cm: dimensions,
        purchase_date: editForm.purchase_date || null,
        purchase_price: toFloat(editForm.purchase_price),
        current_value: toFloat(editForm.current_value),
        depreciation_rate: toFloat(editForm.depreciation_rate),
        rental_price_per_day: toFloat(editForm.rental_price_per_day),
        warranty_until: editForm.warranty_until || null,
        serial_number: editForm.serial_number || null,
        barcode: editForm.barcode || null,
        notes: editForm.notes || null,
        power_specs: powerSpecs,
        // Kolumny z migracji kroków realizacji — wysyłane tylko, gdy baza je zwraca (bez nich zapis by się nie udał).
        ...(hasPreCheckColumns
          ? {
              requires_pre_check: Boolean(editForm.requires_pre_check),
              pre_check_instructions:
                typeof editForm.pre_check_instructions === 'string' && editForm.pre_check_instructions.trim()
                  ? editForm.pre_check_instructions.trim()
                  : null,
            }
          : {}),
      });

      await updateEquipmentMutation({ id: equipmentId, payload }).unwrap();

      // basic log set
      const fieldsToLog = [
        { name: 'name', old: equipment?.name, new: editForm.name },
        {
          name: 'warehouse_category_id',
          old: equipment?.warehouse_category_id,
          new: normalizeUuid(editForm.warehouse_category_id),
        },
        { name: 'brand', old: equipment?.brand, new: editForm.brand },
        { name: 'model', old: equipment?.model, new: editForm.model },
        { name: 'description', old: equipment?.description, new: editForm.description },
        { name: 'weight_kg', old: equipment?.weight_kg, new: toFloat(editForm.weight_kg) },
        { name: 'purchase_date', old: equipment?.purchase_date, new: editForm.purchase_date },
        {
          name: 'purchase_price',
          old: equipment?.purchase_price,
          new: toFloat(editForm.purchase_price),
        },
        {
          name: 'rental_price_per_day',
          old: equipment?.rental_price_per_day,
          new: toFloat(editForm.rental_price_per_day),
        },
        { name: 'serial_number', old: equipment?.serial_number, new: editForm.serial_number },
        { name: 'power_specs', old: equipment?.power_specs, new: powerSpecs },
        ...(hasPreCheckColumns
          ? [
              {
                name: 'requires_pre_check',
                old: equipment?.requires_pre_check ? 'Tak' : 'Nie',
                new: editForm.requires_pre_check ? 'Tak' : 'Nie',
              },
              {
                name: 'pre_check_instructions',
                old: equipment?.pre_check_instructions ?? null,
                new:
                  typeof editForm.pre_check_instructions === 'string' && editForm.pre_check_instructions.trim()
                    ? editForm.pre_check_instructions.trim()
                    : null,
              },
            ]
          : []),
      ];
      for (const f of fieldsToLog) await logChange(f.name, f.old, f.new);

      await refetchEquipment();

      setIsEditing(false);
      showSnackbar('Zmiany zostały zapisane', 'success');
    } catch (e: any) {
      console.error(e);
      showSnackbar('Błąd podczas zapisywania', 'error');
    } finally {
      setSaving(false);
    }
  };

  // delete
  const handleDelete = async () => {
    const confirmed = await showConfirm(
      `Czy na pewno chcesz usunąć sprzęt "${equipment?.name}"? Ta operacja jest nieodwracalna.`,
      'Usuń sprzęt',
    );
    if (!confirmed) return;

    try {
      await deleteEquipmentMutation(equipmentId).unwrap();
      showSnackbar('Sprzęt został usunięty', 'success');
      router.push('/crm/equipment');
    } catch (error: any) {
      console.error('Delete equipment error:', error);
      showSnackbar(error?.message || 'Błąd podczas usuwania sprzętu', 'error');
    }
  };

  // generic input change (always strings)
  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target;
    setEditForm((prev: any) => ({ ...prev, [name]: value }));
  };

  const handleThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    showSnackbar('Przesyłanie zdjęcia...', 'info');
    try {
      const url = await uploadImage(file, 'equipment-thumbnails');
      setEditForm((prev: any) => ({ ...prev, thumbnail_url: url }));
      showSnackbar('Zdjęcie zostało przesłane', 'success');
    } catch (err: any) {
      showSnackbar(err?.message || 'Błąd podczas przesyłania zdjęcia', 'error');
    }
  };

  const refreshAll = async () => {
    await Promise.all([refetchEquipment(), refetchUnits()]);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-[#d3bb73]"></div>
      </div>
    );
  }
  if (eqError || !equipment) {
    return (
      <div className="py-12 text-center">
        <Package className="mx-auto mb-4 h-16 w-16 text-[#e5e4e2]/20" />
        <p className="text-[#e5e4e2]/60">Nie znaleziono sprzętu</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push('/crm/equipment')}
            className="rounded-lg p-2 transition-colors hover:bg-[#1c1f33]"
          >
            <ArrowLeft className="h-5 w-5 text-[#e5e4e2]" />
          </button>
          <div>
            <h2 className="flex items-center gap-3 text-2xl font-light text-[#e5e4e2]">
              {equipment.name}
              <span className="text-lg font-normal text-[#d3bb73]">
                {availableUnits}/{totalUnits}
              </span>
            </h2>
            {(equipment.brand || equipment.model) && (
              <p className="mt-1 text-sm text-[#e5e4e2]/60">
                {equipment.brand} {equipment.model}
              </p>
            )}
          </div>
        </div>

        {isEditing ? (
          <ResponsiveActionBar
            actions={[
              {
                label: 'Usuń',
                onClick: handleDelete,
                icon: <Trash2 className="h-4 w-4" />,
                variant: 'danger',
              },
              {
                label: 'Anuluj',
                onClick: handleCancelEdit,
                icon: <X className="h-4 w-4" />,
                variant: 'default',
              },
              {
                label: saving ? 'Zapisywanie…' : 'Zapisz',
                onClick: handleSave,
                icon: <Save className="h-4 w-4" />,
                variant: 'primary',
              },
            ]}
          />
        ) : canEdit ? (
          <ResponsiveActionBar
            actions={[
              {
                label: 'Edytuj',
                onClick: handleEdit,
                icon: <Edit className="h-4 w-4" />,
                variant: 'primary',
              },
            ]}
          />
        ) : null}
      </div>

      {/* TABS */}
      <TabCarousel
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        equipment={equipment}
        units={unitsCount}
      />

      {/* DETAILS */}
      {activeTab === 'details' && (
        <DetailsTab
          equipment={equipment}
          editForm={editForm}
          isEditing={isEditing}
          onInputChange={handleInputChange}
          onThumbnailUpload={handleThumbnailUpload}
          canEdit={canEdit}
          warehouseCategories={warehouseCategories}
          storageLocations={storageLocations}
        />
      )}

      {/* TECHNICAL */}
      {activeTab === 'technical' && (
        <TechnicalTab
          equipment={equipment}
          editForm={editForm}
          isEditing={isEditing}
          onInputChange={handleInputChange}
          onPowerSpecsChange={handlePowerSpecsChange}
          connectorTypes={connectorTypes}
          warehouseCategories={warehouseCategories}
        />
      )}

      {/* PURCHASE */}
      {activeTab === 'purchase' && (
        <PurchaseTab
          equipment={equipment}
          editForm={editForm}
          isEditing={isEditing}
          onInputChange={handleInputChange}
        />
      )}

      {/* COMPONENTS */}
      {activeTab === 'components' && (
        <ComponentsTab
          onUpdated={refetchEquipment}
          equipment={equipment}
          isEditing={isEditing}
          onAdd={async (payload: any) => {
            try {
              const { equipment_id, ...component } = payload;
              await dispatch(addEquipmentComponent({ equipment_id, component }));
              await refetchEquipment();
              showSnackbar('Komponent dodany pomyślnie', 'success');
            } catch (error) {
              showSnackbar('Błąd podczas dodawania komponentu', 'error');
            }
          }}
          onDelete={async (componentId: string) => {
            try {
              await dispatch(deleteEquipmentComponent(componentId));
              await refetchEquipment();
              showSnackbar('Komponent usunięty', 'success');
            } catch (error) {
              showSnackbar('Błąd podczas usuwania komponentu', 'error');
            }
          }}
        />
      )}

      {/* UNITS */}
      {activeTab === 'units' && (
        <UnitsTab
          equipment={equipment}
          units={units}
          locations={storageLocations}
          canEdit={canEdit}
          onUpdate={refreshAll}
          // ✅ pass flags derived from current category special_properties
          customFlags={categoryFlags}
          onUpsertUnit={async (payload: any) => {
            await dispatch(upsertEquipmentUnit(payload));
            await refreshAll();
          }}
          onDeleteUnit={async (unitId: string) => {
            await dispatch(deleteEquipmentUnit(unitId));
            await refreshAll();
          }}
          onDuplicateUnit={async (unit: any) => {
            await dispatch(duplicateEquipmentUnit(unit));
            await refreshAll();
          }}
          onFetchUnitEvents={(unitId: string) => dispatch(fetchUnitEvents(unitId))}
          onAddUnitEvent={async (payload: any) => {
            await dispatch(addUnitEvent(payload));
            await refreshAll();
          }}
          onSetCableQuantity={async (q: number) => {
            await dispatch(setCableQuantity({ equipmentId, quantity: q }));
            await refreshAll();
          }}
          currentEmployee={currentEmployee}
          showSnackbar={showSnackbar}
        />
      )}

      {/* GALLERY */}
      {activeTab === 'gallery' && (
        <EquipmentGallery equipmentId={equipment.id} canManage={canEdit} />
      )}

      {/* FILES */}
      {activeTab === 'files' && <FilesTab equipmentId={equipment.id} canManage={canEdit} />}

      {/* VISUALIZER CATALOG */}
      {activeTab === 'visual' && <VisualTab equipment={equipment} canManage={canEdit} />}

      {activeTab === 'library' && (
        <FixtureLibraryTab equipment={equipment} canManage={canEdit} onOpenFiles={() => setActiveTab('files')} />
      )}

      {/* HISTORY */}
      {activeTab === 'history' && <HistoryTab history={editHistory} loading={historyLoading} />}
    </div>
  );
}
