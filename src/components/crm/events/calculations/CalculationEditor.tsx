import { resolveCalculationPrintCompany } from '@/lib/CRM/calculations/calculationLogo';
import { requestCalculationPdf } from '@/lib/CRM/calculations/calculationActions';
import SendCalculationEmailModal from '../../SendCalculationEmailModal';
import { ImportFromOfferModal } from './ImportFromOfferModal';
import type { ReactNode } from 'react';
import { AddCalculationItemModal } from './AddCalculationItemModal';
import { useState, useRef } from 'react';
import { Eye, Download } from 'lucide-react';
import { useCallback } from 'react';
import { useEffect } from 'react';
import { useMemo } from 'react';
import { supabase } from '@/lib/supabase/browser';
import { availableUnitCounts } from '@/lib/CRM/equipment/availableUnitCounts';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import { Category, CalcItem } from './EventCalculationsTab';
import { DEFAULT_VAT } from '../helpers/calculations/calculations.helper';
import { round2 } from '../helpers/calculations/calculations.helper';
import { rowNet, rowGross } from '../helpers/calculations/calculations.helper';
import { buildCalculationHtml } from '../pdf/buildCalculationHtml';
import { CATEGORY_META } from './calculations.constants';
import { CategorySection } from './CategorySection';
import ResponsiveActionBar from '../../ResponsiveActionBar';
import { ArrowLeft } from 'lucide-react';
import { Import } from 'lucide-react';
import { Boxes } from 'lucide-react';
import VisualizationEquipmentModal from '@/components/crm/visualizations/VisualizationEquipmentModal';
import LogisticsTransportModal from './LogisticsTransportModal';
import {
  LOGISTICS_VEHICLES_SELECT,
  logisticsVehicleHasCost,
  logisticsVehicleInCalculation,
  logisticsVehicles,
  type LogisticsVehicle,
  type LogisticsVehicleRow,
} from '@/lib/CRM/events/logisticsTransport';
import { Truck } from 'lucide-react';
import { Printer } from 'lucide-react';
import { Loader2 } from 'lucide-react';
import { FileText } from 'lucide-react';
import { Mail } from 'lucide-react';
import { Save } from 'lucide-react';
import { Trash2 } from 'lucide-react';
import { Zap } from 'lucide-react';
import { Weight } from 'lucide-react';
import { fmt } from '../helpers/calculations/calculations.helper';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import { getCalculationNumber } from '@/lib/CRM/calculations/calculationNumber';

export function CalculationEditor({
  calculationId,
  eventId,
  inquiryContext,
  itemModalContext,
  readOnly = false,
  onBack,
}: {
  readOnly?: boolean;
  itemModalContext?: ReactNode;
  calculationId: string;
  eventId: string | null;
  inquiryContext?: {
    inquiryId: string;
    name: string;
    date: string | null;
    contactPerson: {
      id: string;
      name: string;
      email: string | null;
      phone: string | null;
    } | null;
  };
  onBack: () => void;
}) {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();

  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<CalcItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [orderChanged, setOrderChanged] = useState(false);
  const [eventName, setEventName] = useState('');
  const [eventDate, setEventDate] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  // „Z wizualizacji” (u538): sprzęt z list przeliczonych wizualizacji eventu / zapytania.
  const [showVisualizationImport, setShowVisualizationImport] = useState(false);
  // Transport z logistyki eventu (u544): auta z zakładki „Logistyka” podpowiadane przy dodawaniu transportu.
  const [logisticsFleet, setLogisticsFleet] = useState<LogisticsVehicle[]>([]);
  const [logisticsModal, setLogisticsModal] = useState<null | { fromAdd: boolean }>(null);
  useEffect(() => {
    if (!eventId) { setLogisticsFleet([]); return; }
    let active = true;
    void (async () => {
      const { data } = await supabase.from('event_vehicles').select(LOGISTICS_VEHICLES_SELECT)
        .eq('event_id', eventId).neq('status', 'cancelled');
      if (active) setLogisticsFleet(logisticsVehicles((data ?? []) as unknown as LogisticsVehicleRow[]));
    })();
    return () => { active = false; };
  }, [eventId]);
  const [editingModalItem, setEditingModalItem] = useState<CalcItem | null>(null);
  const [addModalCategory, setAddModalCategory] = useState<Category | null>(null);
  const [generatedPdfPath, setGeneratedPdfPath] = useState<string | null>(null);
  const [calculationCreatedAt, setCalculationCreatedAt] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfAction, setPdfAction] = useState<'preview' | 'download' | null>(null);
  const pdfActionLock = useRef(false);
  const [showSendEmail, setShowSendEmail] = useState(false);
  const [company, setCompany] = useState<any>(null);
  const [defaultEmail, setDefaultEmail] = useState<string | null>(null);
  const [primaryContact, setPrimaryContact] = useState<{
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);

    try {
      const [{ data: calc }, { data: itemsData }, eventResult] = await Promise.all([
        supabase.from('event_calculations').select('*').eq('id', calculationId).maybeSingle(),
        supabase
          .from('event_calculation_items')
          .select('*')
          .eq('calculation_id', calculationId)
          .order('category')
          .order('position')
          .order('id'),
        eventId
          ? supabase
              .from('events')
              .select('name, event_date, my_company_id, contact_person_id')
              .eq('id', eventId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      const ev = eventResult.data;

      if (calc) {
        setName(calc.name);
        setNotes(calc.notes ?? '');
        setGeneratedPdfPath(calc.generated_pdf_path ?? null);
        setCalculationCreatedAt(calc.created_at ?? null);
      }

      if (itemsData) {
        const equipmentIds = itemsData
          .filter((r: any) => r.source === 'warehouse' && r.source_ref)
          .map((r: any) => r.source_ref as string);

        const equipmentMap: Record<
          string,
          { thumbnail_url: string | null; stock_quantity: number; weight_kg: number | null }
        > = {};

        if (equipmentIds.length > 0) {
          const { data: eqData, error: eqError } = await supabase
            .from('equipment_items')
            .select(
              `
                id,
                thumbnail_url,
                cable_stock_quantity,
                weight_kg,
                warehouse_categories:warehouse_category_id (
                  id,
                  name,
                  special_properties
                )
              `,
            )
            .in('id', equipmentIds);

          if (eqError) throw eqError;

          const unitItemIds = (eqData ?? [])
            .filter((eq: any) => Number(eq.cable_stock_quantity ?? 0) <= 0)
            .map((eq: any) => eq.id);

          // Wszystkie strony egzemplarzy (jedno zapytanie zwraca najwyżej 1000 wierszy).
          const unitCounts: Record<string, number> =
            unitItemIds.length > 0 ? await availableUnitCounts(supabase, unitItemIds) : {};

          for (const eq of eqData ?? []) {
            const simpleQuantity = Number(eq.cable_stock_quantity ?? 0);

            equipmentMap[eq.id] = {
              thumbnail_url: eq.thumbnail_url ?? null,
              stock_quantity: simpleQuantity > 0 ? simpleQuantity : (unitCounts[eq.id] ?? 0),
              weight_kg: eq.weight_kg != null ? Number(eq.weight_kg) : null,
            };
          }
        }

        const vehicleIds = [...new Set(itemsData.filter((row: any) => row.source === 'vehicle' && row.source_ref).map((row: any) => row.source_ref as string))];
        const vehicleLabels = new Map<string, string>();
        if (vehicleIds.length) {
          const { data: vehicles } = await supabase.from('vehicles').select('id,name,registration_number').in('id', vehicleIds);
          for (const vehicle of vehicles || []) vehicleLabels.set(vehicle.id, [vehicle.name, vehicle.registration_number].filter(Boolean).join(' · '));
        }
        setItems(
          itemsData.map((r: any) => {
            const eqInfo = r.source_ref ? equipmentMap[r.source_ref] : null;

            return {
              id: r.id,
              calculation_id: r.calculation_id,
              category: r.category,
              name: r.name,
              description: r.description ?? '',
              unit: r.unit,
              quantity: Number(r.quantity),
              unit_price: Number(r.unit_price),
              days: Number(r.days),
              source: r.source,
              source_ref: r.source_ref,
              transport_estimate: r.transport_estimate ?? null,
              source_label: r.source === 'vehicle' ? vehicleLabels.get(r.source_ref) || 'Pojazd z bazy' : null,
              position: r.position,
              vat_rate: r.vat_rate != null ? Number(r.vat_rate) : DEFAULT_VAT,
              power_watts: r.power_watts != null ? Number(r.power_watts) : null,
              power_source_ref: r.source === 'warehouse' ? r.source_ref ?? null : null,
              weight_kg: r.weight_kg != null ? Number(r.weight_kg) : (eqInfo?.weight_kg ?? null),
              thumbnail_url: eqInfo?.thumbnail_url ?? null,
              stock_quantity: eqInfo?.stock_quantity ?? null,
              editing: false,
            };
          }),
        );
      }

      if (ev) {
        setEventName(ev.name ?? '');
        setEventDate(ev.event_date ?? null);

        const companyQuery = supabase
          .from('my_companies')
          .select(
            'id, name, legal_name, nip, logo_url, street, building_number, apartment_number, postal_code, city, email, phone, website',
          );

        const { data: comp } = ev.my_company_id
          ? await companyQuery.eq('id', ev.my_company_id).maybeSingle()
          : await companyQuery.eq('is_default', true).eq('is_active', true).maybeSingle();

        if (comp) {
          const rawLogo = (comp as any).logo_url as string | null;
          let resolvedLogo = rawLogo;

          if (rawLogo && !/^https?:\/\//i.test(rawLogo) && !rawLogo.startsWith('data:')) {
            const { data: pub } = supabase.storage.from('company-logos').getPublicUrl(rawLogo);
            resolvedLogo = pub?.publicUrl || rawLogo;
          }

          setCompany({ ...comp, logo_url: resolvedLogo });
        } else {
          setCompany(null);
        }

        if (ev.contact_person_id) {
          const { data: contact } = await supabase
            .from('contacts')
            .select('id, first_name, last_name, full_name, email, phone')
            .eq('id', ev.contact_person_id)
            .maybeSingle();

          if (contact) {
            const contactName =
              contact.full_name || `${contact.first_name ?? ''} ${contact.last_name ?? ''}`.trim();

            setPrimaryContact({
              id: contact.id,
              name: contactName || 'Kontakt bez nazwy',
              email: contact.email ?? null,
              phone: contact.phone ?? null,
            });

            setDefaultEmail(contact.email ?? '');
          } else {
            setPrimaryContact(null);
            setDefaultEmail('');
          }
        } else {
          setPrimaryContact(null);
          setDefaultEmail('');
        }
      } else if (inquiryContext) {
        setEventName(inquiryContext.name);
        setEventDate(inquiryContext.date);
        setPrimaryContact(inquiryContext.contactPerson);
        setDefaultEmail(inquiryContext.contactPerson?.email ?? '');

        const { data: comp } = await supabase
          .from('my_companies')
          .select('id, name, legal_name, nip, logo_url, street, building_number, apartment_number, postal_code, city, email, phone, website')
          .eq('is_default', true)
          .eq('is_active', true)
          .maybeSingle();
        setCompany(comp ?? null);
      }
    } catch (error) {
      console.error('Error loading calculation:', error);
      showSnackbar('Błąd podczas ładowania kalkulacji', 'error');
    } finally {
      setLoading(false);
    }
  }, [calculationId, eventId, inquiryContext, showSnackbar]);

  useEffect(() => {
    load();
  }, [load]);

  const openAddModal = (category: Category, manual = false) => {
    // „Dodaj” w sekcji Transport: najpierw auta z logistyki, których nie ma jeszcze w kalkulacji (z wyborem „Dodaj ręcznie”).
    if (category === 'transport' && !manual && logisticsPending.length > 0) {
      setLogisticsModal({ fromAdd: true });
      return;
    }
    setEditingModalItem(null);
    setAddModalCategory(category);
  };

  const serializeItem = (item: CalcItem, position: number) => ({
      calculation_id: calculationId,
      category: item.category,
      name: item.name,
      description: item.description || '',
      unit: item.unit || 'szt.',
      quantity: Number(item.quantity) || 0,
      unit_price: Number(item.unit_price) || 0,
      days: Number(item.days) || 1,
      source: item.source,
      source_ref: item.source_ref ?? null,
      transport_estimate: item.category === 'transport' ? item.transport_estimate ?? null : null,
      position,
      vat_rate: Number(item.vat_rate ?? DEFAULT_VAT),
      power_watts: item.power_watts ?? null,
      weight_kg: item.weight_kg ?? null,
  });

  const persistItem = async (item: CalcItem, position: number): Promise<string | null> => {
    setGeneratedPdfPath(null);
    const row = serializeItem(item, position);

    if (item.id) {
      const { error } = await supabase
        .from('event_calculation_items')
        .update(row)
        .eq('id', item.id);
      if (error) {
        console.error('Error updating item:', error);
        showSnackbar('Błąd zapisu pozycji', 'error');
        return null;
      }
      return item.id;
    } else {
      const { data, error } = await supabase
        .from('event_calculation_items')
        .insert(row)
        .select('id')
        .single();
      if (error || !data) {
        console.error('Error inserting item:', error);
        showSnackbar('Błąd dodawania pozycji', 'error');
        return null;
      }
      return data.id;
    }
  };

  const addItemFromModal = async (item: CalcItem) => {
    // Sprzęt, który już jest w kalkulacji (ta sama kategoria): ilość trafia do istniejącej pozycji zamiast drugiej linii
    // z tym samym sprzętem — nazwa, cena, dni i VAT tej pozycji bez zmian.
    const target =
      item.source === 'warehouse' && item.source_ref
        ? items.find((row) => row.id && row.category === item.category && row.source === 'warehouse' && row.source_ref === item.source_ref)
        : undefined;
    if (target?.id) {
      const quantity = round2(Number(target.quantity || 0) + Number(item.quantity || 0));
      const saved = await persistItem({ ...target, quantity }, target.position ?? 0);
      if (!saved) throw new Error('Nie udało się zwiększyć ilości pozycji. Spróbuj ponownie.');
      setItems((prev) => prev.map((row) => (row.id === target.id ? { ...row, quantity } : row)));
      await supabase
        .from('event_calculations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', calculationId);
      showSnackbar(`Sprzęt był już w kalkulacji — zwiększono ilość do ${quantity} ${target.unit || 'szt.'}`, 'success');
      return;
    }
    const position = Math.max(-1, ...items.map((it) => it.position ?? -1)) + 1;
    const newId = await persistItem(item, position);
    if (!newId) throw new Error('Nie udało się dodać pozycji. Spróbuj ponownie.');
    if (newId) {
      setItems((prev) => [...prev, { ...item, id: newId, position }]);
      await supabase
        .from('event_calculations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', calculationId);
    }
  };

  const updateItem = (index: number, patch: Partial<CalcItem>) => {
    setGeneratedPdfPath(null);
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  };

  const reorderItems = (category: Category, from: number, to: number) => {
    if (saving || generatingPdf || from === to) return;
    const categoryItems = items.filter((item) => item.category === category);
    if (!categoryItems[from] || !categoryItems[to]) return;
    const [moved] = categoryItems.splice(from, 1);
    categoryItems.splice(to, 0, moved);
    let categoryIndex = 0;
    setItems(items.map((item, position) => ({
      ...(item.category === category ? categoryItems[categoryIndex++] : item), position,
    })));
    setOrderChanged(true);
  };

  const removeItem = async (index: number) => {
    setGeneratedPdfPath(null);
    const item = items[index];
    if (item?.id) {
      const { error } = await supabase.from('event_calculation_items').delete().eq('id', item.id);
      if (error) {
        showSnackbar('Błąd usuwania pozycji', 'error');
        return;
      }
    }
    setItems((prev) => prev.filter((_, i) => i !== index));
    await supabase
      .from('event_calculations')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', calculationId);
  };

  const toggleEdit = (index: number, editing: boolean) => {
    if (!editing || saving || generatingPdf) return;
    const item = items[index];
    if (item) { setEditingModalItem(item); setAddModalCategory(item.category); }
  };

  const saveModalItem = async (item: CalcItem) => {
    if (!editingModalItem) { await addItemFromModal(item); return; }
    const current = items.find(row => row.id === editingModalItem.id);
    if (!current) throw new Error('Pozycja nie jest już dostępna. Otwórz kalkulację ponownie.');
    const saved = await persistItem({ ...item, id: current.id }, current.position);
    if (!saved) throw new Error('Nie udało się zapisać zmian. Formularz pozostaje otwarty.');
    setItems(previous => previous.map(row => row.id === saved ? { ...item, id: saved, position: row.position, editing: false } : row));
  };

  const calcRefs = useMemo(() => new Set(items.map((i) => i.source_ref).filter(Boolean) as string[]), [items]);
  const logisticsPending = useMemo(
    () => logisticsFleet.filter((v) => logisticsVehicleHasCost(v) && !logisticsVehicleInCalculation(v, calcRefs)),
    [logisticsFleet, calcRefs],
  );
  const grouped = useMemo(() => {
    const map: Record<Category, CalcItem[]> = {
      equipment: [],
      staff: [],
      transport: [],
      other: [],
    };
    items.forEach((it) => map[it.category].push(it));
    return map;
  }, [items]);

  const categoryTotals = useMemo(() => {
    const totals: Record<Category, number> = {
      equipment: 0,
      staff: 0,
      transport: 0,
      other: 0,
    };
    items.forEach((it) => {
      totals[it.category] += rowNet(it);
    });
    return totals;
  }, [items]);

  const categoryTotalsGross = useMemo(() => {
    const totals: Record<Category, number> = {
      equipment: 0,
      staff: 0,
      transport: 0,
      other: 0,
    };
    items.forEach((it) => {
      totals[it.category] += rowGross(it);
    });
    return totals;
  }, [items]);

  const grandTotal = useMemo(
    () => round2(Object.values(categoryTotals).reduce((a, b) => a + b, 0)),
    [categoryTotals],
  );

  const grandTotalGross = useMemo(
    () => round2(Object.values(categoryTotalsGross).reduce((a, b) => a + b, 0)),
    [categoryTotalsGross],
  );

  const handleSave = async () => {
    if (saving || readOnly) return false;
    setSaving(true);

    try {
      const { error: updErr } = await supabase
        .from('event_calculations')
        .update({
          name,
          notes,
          updated_at: new Date().toISOString(),
          ...(orderChanged ? { generated_pdf_path: null, generated_pdf_at: null } : {}),
        })
        .eq('id', calculationId);

      if (updErr) throw updErr;

      const itemsToSave = items.map((item, index) => ({
        ...item,
        id: item.id || crypto.randomUUID(),
        position: index,
      }));

      // One request for the complete order, instead of a request for every row.
      if (itemsToSave.length) {
        const { data: savedItems, error: itemsError } = await supabase
          .from('event_calculation_items')
          .upsert(itemsToSave.map((item) => ({ ...serializeItem(item, item.position), id: item.id })))
          .select('id');
        if (itemsError) throw itemsError;
        if (savedItems?.length !== itemsToSave.length) throw new Error('Nie udało się potwierdzić zapisu wszystkich pozycji.');
      }
      setOrderChanged(false);

      showSnackbar('Zapisano kalkulację', 'success');

      // Keep the editor mounted and preserve any fields edited while the request ran.
      setItems((current) => current.map((item) => {
        const originalIndex = items.indexOf(item);
        return originalIndex >= 0 ? { ...itemsToSave[originalIndex], editing: false } : item;
      }));
      setGeneratedPdfPath(null);
      return true;
    } catch (e: any) {
      console.error(e);
      showSnackbar(e.message || 'Błąd zapisu', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCalc = () => {
    if (readOnly) return;
    showConfirm({
      title: 'Usunąć kalkulację?',
      message: 'Tej operacji nie można cofnąć.',
      confirmText: 'Usuń',
      cancelText: 'Anuluj',
    }).then(async (confirmed: boolean | void) => {
      if (confirmed) {
        const { error } = await supabase.from('event_calculations').delete().eq('id', calculationId);
        if (error) { showSnackbar(error.message, 'error'); return; }
        onBack();
      } else {
        showSnackbar('Anulowano usuwanie kalkulacji', 'warning');
      }
    });
  };

  const appendImportedItems = async (imported: CalcItem[]) => {
    setGeneratedPdfPath(null);
    const savedItems: CalcItem[] = [];
    for (const it of imported) {
      const position = items.length + savedItems.length;
      const newId = await persistItem({ ...it, editing: false }, position);
      if (newId) {
        savedItems.push({ ...it, id: newId, editing: false });
      }
    }
    if (savedItems.length > 0) {
      setItems((prev) => [...prev, ...savedItems]);
      await supabase
        .from('event_calculations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', calculationId);
      showSnackbar(`Zaimportowano ${savedItems.length} pozycji`, 'success');
    }
  };

  const handlePrint = async () => {
    let printCompany;
    try {
      printCompany = await resolveCalculationPrintCompany(company);
    } catch (error: any) {
      showSnackbar(error.message || 'Nie udało się wczytać logo do wydruku.', 'error');
      return;
    }
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const { data: employee } = await supabase
      .from('employees')
      .select('name, surname, email, phone_number')
      .eq('auth_user_id', user?.id)
      .maybeSingle();

    const preparedBy = employee
      ? {
          name:
            [employee.name, employee.surname].filter(Boolean).join(' ') ??
            'Nieznany użytkownik',
          email: employee.email ?? user?.email ?? null,
          phone: employee.phone_number ?? null,
        }
      : {
          name: user?.email ?? 'Nieznany użytkownik',
          email: user?.email ?? null,
          phone: null,
        };

    const html = buildCalculationHtml({
      calculationNumber: getCalculationNumber(calculationId, calculationCreatedAt),
      name,
      notes,
      eventName,
      eventDate,
      grouped,
      categoryTotals,
      categoryTotalsGross,
      grandTotal,
      grandTotalGross,
      company: printCompany,
      totalPowerWatts,
      contactPerson: primaryContact
        ? {
            name: primaryContact.name,
            email: primaryContact.email ?? '',
            phone: primaryContact.phone ?? '',
          }
        : null,
      preparedBy,
    });
    const w = window.open('', '_blank');
    if (!w) {
      showSnackbar('Wyskakujące okna zablokowane', 'warning');
      return;
    }
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  };

  const handleGeneratePdf = async () => {
    if (!items.length) {
      showSnackbar('Kalkulacja nie zawiera pozycji', 'warning');
      return;
    }

    setGeneratingPdf(true);
    try {
      if (!(await handleSave())) return;
      const { data: savedCalculation, error: revisionError } = await supabase.from('event_calculations').select('content_revision,name,notes').eq('id', calculationId).single();
      if (revisionError) throw revisionError;
      const { data: savedRows, error: rowsError } = await supabase.from('event_calculation_items').select('*').eq('calculation_id', calculationId).order('position').order('id');
      if (rowsError) throw rowsError;
      const savedGrouped: Record<Category, CalcItem[]> = { equipment: [], staff: [], transport: [], other: [] };
      const savedTotals = { equipment: 0, staff: 0, transport: 0, other: 0 };
      const savedGross = { equipment: 0, staff: 0, transport: 0, other: 0 };
      for (const item of (savedRows || []) as CalcItem[]) { savedGrouped[item.category].push(item); savedTotals[item.category] += rowNet(item); savedGross[item.category] += rowGross(item); }

      const {
        data: { user },
      } = await supabase.auth.getUser();

      const { data: employee } = await supabase
        .from('employees')
        .select('name, surname, email, phone_number')
        .eq('auth_user_id', user?.id)
        .maybeSingle();

      const preparedBy = employee
        ? {
            name:
              `${employee.name ?? ''} ${employee.surname ?? ''}`.trim(),
            email: employee.email ?? user?.email ?? null,
            phone: employee.phone_number ?? null,
          }
        : {
            name: user?.email ?? 'Nieznany użytkownik',
            email: user?.email ?? null,
            phone: null,
          };

      const html = buildCalculationHtml({
        calculationNumber: getCalculationNumber(calculationId, calculationCreatedAt),
        name: savedCalculation.name,
        notes: savedCalculation.notes || '',
        eventName,
        eventDate,
        grouped: savedGrouped,
        categoryTotals: savedTotals,
        categoryTotalsGross: savedGross,
        grandTotal: round2(Object.values(savedTotals).reduce((sum, value) => sum + value, 0)),
        grandTotalGross: round2(Object.values(savedGross).reduce((sum, value) => sum + value, 0)),
        company: await resolveCalculationPrintCompany(company),
        totalPowerWatts: (savedRows || []).reduce((sum, item) => sum + Number(item.power_watts || 0) * Number(item.quantity || 0), 0),
        contactPerson: primaryContact
          ? {
              name: primaryContact.name,
              email: primaryContact.email ?? '',
              phone: primaryContact.phone ?? '',
            }
          : null,
        preparedBy,
      });

      const data = await requestCalculationPdf({
        expectedRevision: savedCalculation.content_revision,
        eventId, inquiryId: inquiryContext?.inquiryId ?? null, calculationId,
        eventName, calculationName: name, html, createdBy: user?.id ?? null,
        previousPdfPath: generatedPdfPath,
      });

      setGeneratedPdfPath(data.storagePath);
      showSnackbar(
        eventId ? 'PDF kalkulacji zapisany w plikach eventu' : 'PDF kalkulacji zapisany przy zapytaniu',
        'success',
      );
    } catch (e: any) {
      console.error(e);
      showSnackbar(e.message || 'Błąd generowania PDF', 'error');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleSavedPdf = async (action: 'preview' | 'download') => {
    if (pdfActionLock.current || saving || generatingPdf || !generatedPdfPath || orderChanged) return;
    pdfActionLock.current = true;
    setPdfAction(action);
    // Open synchronously so the browser does not treat the preview as a popup.
    const preview = action === 'preview' ? window.open('', '_blank') : null;
    if (preview) preview.opener = null;
    try {
      if (action === 'preview' && !preview) throw new Error('Przeglądarka zablokowała podgląd. Zezwól na otwieranie nowej karty lub wybierz „Pobierz PDF”.');
      const { data: calculation, error: calculationError } = await supabase.from('event_calculations')
        .select('name,generated_pdf_path,generated_pdf_revision,content_revision').eq('id', calculationId).single();
      if (calculationError) throw calculationError;
      if (!calculation.generated_pdf_path || calculation.generated_pdf_revision !== calculation.content_revision) {
        setGeneratedPdfPath(null);
        throw new Error('Kalkulacja zmieniła się od wygenerowania dokumentu. Wygeneruj aktualny PDF.');
      }
      if (action === 'preview') {
        const { data, error } = await supabase.storage.from('event-files').createSignedUrl(calculation.generated_pdf_path, 300);
        if (error || !data?.signedUrl) throw error || new Error('Nie udało się otworzyć PDF.');
        if (preview && !preview.closed) preview.location.href = data.signedUrl;
      } else {
        const { data: file, error } = await supabase.storage.from('event-files').download(calculation.generated_pdf_path);
        if (error || !file) throw error || new Error('Nie udało się pobrać PDF.');
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${(calculation.name || 'Kalkulacja').replace(/[\\/:*?"<>|]/g, '_')}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
    } catch (error: any) {
      preview?.close();
      showSnackbar(error.message || 'Nie udało się odczytać PDF kalkulacji.', 'error');
    } finally {
      pdfActionLock.current = false;
      setPdfAction(null);
    }
  };

  const handleOpenSendEmail = async () => {
    if (readOnly) return;
    if (!generatedPdfPath || orderChanged) {
      showSnackbar('Najpierw wygeneruj PDF kalkulacji', 'warning');
      return;
    }
    setShowSendEmail(true);
  };

  const totalPowerWatts = useMemo(
    () =>
      items.reduce(
        (sum, item) => sum + Number(item.power_watts || 0) * Number(item.quantity || 0),
        0,
      ),
    [items],
  );

  const totalPowerAmps230 = useMemo(() => {
    if (totalPowerWatts === 0) return 0;
    return round2(totalPowerWatts / 230);
  }, [totalPowerWatts]);

  const totalPowerAmps400 = useMemo(() => {
    if (totalPowerWatts === 0) return 0;
    return round2(totalPowerWatts / (400 * 1.732));
  }, [totalPowerWatts]);

  const totalWeightKg = useMemo(
    () =>
      items.reduce(
        (sum, item) => sum + Number(item.weight_kg || 0) * Number(item.quantity || 0),
        0,
      ),
    [items],
  );

  const fmtPower = (watts: number) =>
    watts >= 1000 ? `${(watts / 1000).toFixed(2)} kW` : `${watts.toFixed(0)} W`;

  const fmtWeight = (kg: number) =>
    kg >= 1000 ? `${(kg / 1000).toFixed(2)} t` : `${kg.toFixed(1)} kg`;

  if (loading) {
    return (
      <div className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-8 text-center text-[#e5e4e2]/60">
        Wczytywanie...
      </div>
    );
  }

  return (
    <div><button type="button" onClick={onBack} className="mb-3 text-sm text-[#d3bb73]">Wróć do listy kalkulacji</button>
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="rounded-lg border border-[#d3bb73]/30 p-2 text-[#d3bb73] hover:bg-[#d3bb73]/10"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <input
            value={name}
            disabled={readOnly || saving || generatingPdf}
            onChange={(e) => { setName(e.target.value); setGeneratedPdfPath(null); }}
            className="rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-3 py-2 text-lg font-light text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
          />
        </div>

        <ResponsiveActionBar
          mobileBreakpoint={4000}
          actions={[
            {
              label: 'Importuj z oferty',
              disabled: saving || generatingPdf || Boolean(pdfAction),
              onClick: () => setShowImport(true),
              icon: <Import className="h-4 w-4" />,
              show: !readOnly && Boolean(eventId || inquiryContext?.inquiryId),
            },
            {
              label: 'Z wizualizacji',
              disabled: saving || generatingPdf || Boolean(pdfAction),
              // Serwer dopisuje pozycje w bazie — najpierw zapis zmian z edytora, żeby ich nie zgubić przy odświeżeniu.
              onClick: async () => { if (await handleSave()) setShowVisualizationImport(true); },
              icon: <Boxes className="h-4 w-4" />,
              show: !readOnly && Boolean(eventId || inquiryContext?.inquiryId),
            },
            {
              label: 'Z logistyki',
              disabled: saving || generatingPdf || Boolean(pdfAction),
              onClick: () => setLogisticsModal({ fromAdd: false }),
              icon: <Truck className="h-4 w-4" />,
              show: !readOnly && logisticsFleet.some(logisticsVehicleHasCost),
            },
            {
              label: 'Drukuj',
              disabled: saving || generatingPdf || Boolean(pdfAction),
              onClick: handlePrint,
              icon: <Printer className="h-4 w-4" />,
            },
            {
              label: generatingPdf ? 'Generuję...' : 'Generuj PDF',
              show: !readOnly,
              onClick: handleGeneratePdf,
              disabled: saving || generatingPdf || Boolean(pdfAction),
              icon: generatingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              ),
            },
            {
              label: pdfAction === 'preview' ? 'Otwieram PDF…' : 'Podgląd PDF',
              show: Boolean(generatedPdfPath) && !orderChanged,
              onClick: () => void handleSavedPdf('preview'),
              disabled: saving || generatingPdf || Boolean(pdfAction),
              icon: pdfAction === 'preview' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />,
            },
            {
              label: pdfAction === 'download' ? 'Pobieram PDF…' : 'Pobierz PDF',
              show: Boolean(generatedPdfPath) && !orderChanged,
              onClick: () => void handleSavedPdf('download'),
              disabled: saving || generatingPdf || Boolean(pdfAction),
              icon: pdfAction === 'download' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />,
            },
            {
              label: 'Wyślij email',
              show: !readOnly,
              onClick: handleOpenSendEmail,
              disabled: !generatedPdfPath || orderChanged || saving || generatingPdf || Boolean(pdfAction),
              icon: <Mail className="h-4 w-4" />,
            },
            {
              label: saving ? 'Zapisywanie...' : 'Zapisz',
              show: !readOnly,
              onClick: handleSave,
              disabled: saving || generatingPdf || Boolean(pdfAction),
              variant: 'primary',
              icon: <Save className="h-4 w-4" />,
            },
            {
              label: 'Usuń kalkulację',
              disabled: saving || generatingPdf || Boolean(pdfAction),
              show: !readOnly,
              onClick: handleDeleteCalc,
              variant: 'danger',
              icon: <Trash2 className="h-4 w-4" />,
            },
          ]}
        />
      </div>

      <fieldset className="min-w-0 space-y-4" disabled={readOnly || saving || generatingPdf}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        {(Object.keys(CATEGORY_META) as Category[]).map((cat) => {
          const Icon = CATEGORY_META[cat].icon;
          return (
            <div key={cat} className="rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-4">
              <div className="mb-2 flex items-center gap-2 text-sm text-[#e5e4e2]/60">
                <Icon className="h-4 w-4 text-[#d3bb73]" />
                {CATEGORY_META[cat].label}
              </div>
              <div className="text-lg font-light text-[#e5e4e2]">
                {fmt(categoryTotals[cat])} <span className="text-xs text-[#e5e4e2]/50">netto</span>
              </div>
              <div className="text-sm font-light text-[#d3bb73]">
                {fmt(categoryTotalsGross[cat])}{' '}
                <span className="text-xs text-[#d3bb73]/70">brutto</span>
              </div>
              <div className="mt-1 text-xs text-[#e5e4e2]/50">{grouped[cat].length} pozycji</div>
            </div>
          );
        })}
      </div>

      <p className="text-xs text-[#e5e4e2]/60">
        Przeciągnij pozycję za uchwyt po lewej, aby zmienić kolejność w sekcji. Kliknij „Zapisz”, aby ją zachować.
        {orderChanged && <span className="ml-1 text-[#d3bb73]">Kolejność została zmieniona. Po zapisaniu wygeneruj ponownie PDF przed wysyłką.</span>}
      </p>
      {!readOnly && logisticsPending.length > 0 && (
        // Podpowiedź (u544): auta z logistyki eventu, których nie ma w kalkulacji.
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#d3bb73]/25 bg-[#d3bb73]/[0.06] px-4 py-3">
          <Truck className="h-5 w-5 shrink-0 text-[#d3bb73]" />
          <p className="min-w-0 flex-1 text-sm text-[#e5e4e2]/80">
            W logistyce eventu {logisticsPending.length === 1 ? 'jest auto' : 'są auta'}: {logisticsPending.map((v) => v.label).join(', ')} — dodać transport do kalkulacji?
          </p>
          <button type="button" onClick={() => setLogisticsModal({ fromAdd: false })}
            className="rounded-lg bg-[#d3bb73]/15 px-3 py-1.5 text-sm text-[#d3bb73] hover:bg-[#d3bb73]/25">Wybierz auta</button>
        </div>
      )}
      {(Object.keys(CATEGORY_META) as Category[]).map((cat) => (
        <CategorySection
          key={cat}
          category={cat}
          items={grouped[cat]}
          allItems={items}
          onAdd={() => openAddModal(cat)}
          onUpdate={updateItem}
          onRemove={removeItem}
          onToggleEdit={toggleEdit}
          onReorder={reorderItems}
          reorderingDisabled={saving || generatingPdf}
        />
      ))}

      <div className="rounded-xl border border-[#d3bb73]/30 bg-[#1c1f33] p-4">
        <div className="mb-2 text-sm font-medium text-[#e5e4e2]/60">Notatki</div>
        <textarea
          value={notes}
          onChange={(e) => { setNotes(e.target.value); setGeneratedPdfPath(null); }}
          rows={3}
          placeholder="Dodatkowe uwagi do kalkulacji..."
          className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0a0d1a] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-6 rounded-xl border border-[#d3bb73]/30 bg-[#0a0d1a] p-4">
        {(totalPowerWatts > 0 || totalWeightKg > 0) && (
          <div className="flex flex-wrap items-center gap-6">
            {totalPowerWatts > 0 && (
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-amber-400" />
                  <div>
                    <div className="text-xs uppercase tracking-wider text-amber-400/70">
                      Pobor mocy
                    </div>
                    <div className="text-lg font-light text-amber-400">
                      {fmtPower(totalPowerWatts)}
                    </div>
                  </div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wider text-[#e5e4e2]/50">
                    1f / 230V
                  </div>
                  <div className="text-sm font-light text-[#e5e4e2]/80">
                    {totalPowerAmps230.toFixed(1)} A
                  </div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wider text-[#e5e4e2]/50">
                    3f / 400V
                  </div>
                  <div className="text-sm font-light text-[#e5e4e2]/80">
                    {totalPowerAmps400.toFixed(1)} A
                  </div>
                </div>
              </div>
            )}
            {totalWeightKg > 0 && (
              <div className="flex items-center gap-2">
                <Weight className="h-4 w-4 text-sky-400" />
                <div>
                  <div className="text-xs uppercase tracking-wider text-sky-400/70">Waga</div>
                  <div className="text-lg font-light text-sky-400">{fmtWeight(totalWeightKg)}</div>
                </div>
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-6">
          <div className="text-right">
            <div className="text-xs uppercase tracking-wider text-[#e5e4e2]/50">Netto</div>
            <div className="text-xl font-light text-[#e5e4e2]">{fmt(grandTotal)} PLN</div>
          </div>
          <div className="text-right">
            <div className="text-xs uppercase tracking-wider text-[#e5e4e2]/50">VAT</div>
            <div className="text-xl font-light text-[#e5e4e2]/80">
              {fmt(round2(grandTotalGross - grandTotal))} PLN
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs uppercase tracking-wider text-[#d3bb73]">Brutto</div>
            <div className="text-3xl font-light text-[#d3bb73]">{fmt(grandTotalGross)} PLN</div>
          </div>
        </div>
      </div>

      <FullScreenLoader
        show={generatingPdf}
        title="Generuję PDF kalkulacji"
        description="Proszę chwilę poczekać..."
      />

      {showImport && (eventId || inquiryContext?.inquiryId) && (
        <ImportFromOfferModal
          inquiryId={inquiryContext?.inquiryId}
          eventId={eventId}
          existingRefs={new Set(items.map((i) => i.source_ref).filter(Boolean) as string[])}
          onClose={() => setShowImport(false)}
          onImport={(picked) => {
            appendImportedItems(picked);
            setShowImport(false);
          }}
        />
      )}

      {logisticsModal && (
        <LogisticsTransportModal
          vehicles={logisticsFleet}
          existingRefs={calcRefs}
          existingCount={items.length}
          onClose={() => setLogisticsModal(null)}
          onManual={logisticsModal.fromAdd ? () => { setLogisticsModal(null); openAddModal('transport', true); } : undefined}
          onImport={async (picked) => {
            await appendImportedItems(picked);
            setLogisticsModal(null);
          }}
        />
      )}

      {showVisualizationImport && (eventId || inquiryContext?.inquiryId) && (
        <VisualizationEquipmentModal
          target={{ kind: 'calculation', eventId, inquiryId: inquiryContext?.inquiryId ?? null, calculationId }}
          onClose={() => setShowVisualizationImport(false)}
          onDone={async (result) => {
            setShowVisualizationImport(false);
            setGeneratedPdfPath(null);
            await load();
            showSnackbar(result.message, result.level === 'error' ? 'error' : result.level);
          }}
        />
      )}

      {showSendEmail && (
        <SendCalculationEmailModal
          inquiryId={inquiryContext?.inquiryId}
          calculationId={calculationId}
          eventId={eventId}
          contactPerson={primaryContact}
          defaultEmail={defaultEmail ?? ''}
          recipientName={primaryContact?.name ?? ''}
          calculationName={name}
          eventName={eventName}
          onClose={() => setShowSendEmail(false)}
        />
      )}

      {addModalCategory && (
        <AddCalculationItemModal
          key={editingModalItem?.id || `new-${addModalCategory}`}
          initialItem={editingModalItem || undefined}
          calculationId={calculationId}
          contextPanel={itemModalContext}
          category={addModalCategory}
          existingItems={items}
          existingCount={items.filter((it) => it.category === addModalCategory).length}
          onAdd={saveModalItem}
          onClose={() => { setAddModalCategory(null); setEditingModalItem(null); }}
        />
      )}
    </fieldset>
    </div></div>
  );
}
