'use client';

import { eventTravelMinutes } from '@/lib/CRM/events/travelPlan';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Plus,
  Filter,
  AlertCircle,
  Clock,
  ChevronDown,
  Save,
  RotateCcw,
  UserPlus,
  ZoomIn,
  ZoomOut,
  MoveHorizontal,
  Layers,
} from 'lucide-react';
import {
  useGetEventPhasesQuery,
  useGetPhaseTypesQuery,
  useGetFlexibleTravelPhasesQuery,
  useCreatePhaseMutation,
  useSaveFlexibleTravelPhaseMutation,
  useUpdatePhaseMutation,
  useDeletePhaseMutation,
  EventPhase,
  eventPhasesApi,
} from '@/store/api/eventPhasesApi';
import { PhaseTimelineView } from './PhaseTimelineView';
import { PhaseResourcesPanel } from './PhaseResourcesPanel';
import { ResourceTimeline } from './ResourceTimeline';
import { PhaseAssignmentsLoader, PhaseAssignmentsData } from './PhaseAssignmentsLoader';
import { ScheduleContextLanes, ScheduleIssuesPanel } from './ScheduleContextParts';
import { useScheduleContext } from './useScheduleContext';
import {
  contextRange,
  personIssues,
  vehicleIssues,
  type ScheduleSpan,
} from '@/lib/CRM/events/scheduleContext';
import { isWarehousePhase, phaseRank, suggestPhaseTimes } from '@/lib/CRM/events/phaseSuggestions';
import { AddPhaseModal } from '../Modals/AddPhaseModal';
import { EditPhaseModal } from '../Modals/EditPhaseModal';
import { AddPhaseAssignmentModal } from '../Modals/AddPhaseAssignmentModal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import {
  eventsApi,
  useGetEventEmployeesQuery,
  useGetEventVehiclesQuery,
  useGetEventEquipmentQuery,
} from '../../../store/api/eventsApi';
import { useAppDispatch } from '@/store/hooks';
import { supabase } from '@/lib/supabase/client';

interface EventPhasesTimelineProps {
  eventId: string;
  eventStartDate: string;
  eventEndDate: string;
  initialPlannedSetupAt?: string | null;
  initialPlannedTeardownAt?: string | null;
  onContractScheduleSaved?: (schedule: {
    planned_setup_at: string | null;
    planned_teardown_at: string | null;
  }) => void;
}

type ZoomLevel = 'days' | 'hours' | 'quarter_hours';
type ResourceFilter = 'all' | 'selected' | 'event';

/** „Inne eventy tego dnia” na harmonogramie — wybór zapamiętany w przeglądarce. */
const CONTEXT_KEY = 'mavinci.timeline.dayContext';
const timeOf = (value: unknown) => {
  const time = typeof value === 'string' && value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
};
const personLabel = (employee: any) => `${employee?.name ?? ''} ${employee?.surname ?? ''}`.trim();
const vehicleLabel = (row: any) => {
  const vehicle = row?.vehicle ?? null;
  if (vehicle?.name) return `${vehicle.name}${vehicle.registration_number ? ` (${vehicle.registration_number})` : ''}`;
  return row?.external_vehicle_name || null;
};

export const EventPhasesTimeline: React.FC<EventPhasesTimelineProps> = ({
  eventId,
  eventStartDate,
  eventEndDate,
  initialPlannedSetupAt,
  initialPlannedTeardownAt,
}) => {
  const dispatch = useAppDispatch();
  const { data: phases = [], isLoading } = useGetEventPhasesQuery(eventId, {
    refetchOnMountOrArgChange: true,
  });
  const { data: eventEmployees = [] } = useGetEventEmployeesQuery(eventId, { skip: !eventId });
  const { data: eventVehicles = [] } = useGetEventVehiclesQuery(eventId, {
    skip: !eventId,
    refetchOnMountOrArgChange: true,
  });
  const { data: eventEquipment = [] } = useGetEventEquipmentQuery(eventId, { skip: !eventId });

  const { data: phaseTypes = [] } = useGetPhaseTypesQuery();
  const { data: flexiblePhases = [] } = useGetFlexibleTravelPhasesQuery(eventId);
  const [createPhase] = useCreatePhaseMutation();
  const [removeFlexible] = useSaveFlexibleTravelPhaseMutation();
  const [applyingTravel, setApplyingTravel] = useState(false);
  const applyingTravelRef = useRef(false);
  const [updatePhase] = useUpdatePhaseMutation();
  const [deletePhase] = useDeletePhaseMutation();
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{
    pointerId: number;
    startX: number;
    startScrollLeft: number;
  } | null>(null);
  const zoomCenterRef = useRef(0.5);
  const [isPanning, setIsPanning] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>('hours');
  const [showWarehousePhases, setShowWarehousePhases] = useState(true);
  const [resourceFilter, setResourceFilter] = useState<ResourceFilter>('all');
  const [selectedPhase, setSelectedPhase] = useState<EventPhase | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showQuickEmployeeModal, setShowQuickEmployeeModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showResourcePanel, setShowResourcePanel] = useState(false);
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [draftChanges, setDraftChanges] = useState<
    Record<string, { start_time: string; end_time: string }>
  >({});
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [phaseAssignments, setPhaseAssignments] = useState<PhaseAssignmentsData[]>([]);
  const [importingContractPhase, setImportingContractPhase] = useState(false);
  const importContractPhaseLock = useRef(false);
  const normalizeContractPhase = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const contractSchedule = [
    { key: 'montaz', label: 'Montaż', legacy: initialPlannedSetupAt },
    { key: 'demontaz', label: 'Demontaż', legacy: initialPlannedTeardownAt },
  ].map(item => ({
    ...item,
    phase: [...phases].sort((a,b)=>Date.parse(a.start_time)-Date.parse(b.start_time)).find(phase =>
      [phase.phase_type?.name || '', phase.name].some(name => {
        const normalized = normalizeContractPhase(name);
        return normalized === item.key || normalized.startsWith(`${item.key} `);
      })),
    type: phaseTypes.find(type=>normalizeContractPhase(type.name) === item.key),
  }));
  const importContractPhase = async (item: typeof contractSchedule[number]) => {
    if (importContractPhaseLock.current || !item.type || !item.legacy) return;
    const start = new Date(item.legacy);
    const hours = Number(item.type.default_duration_hours);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(hours) || hours <= 0) {
      showSnackbar('Uzupełnij poprawny termin i domyślny czas trwania fazy.', 'error'); return;
    }
    importContractPhaseLock.current = true; setImportingContractPhase(true);
    try {
      await createPhase({event_id:eventId,phase_type_id:item.type.id,name:item.label,
        start_time:start.toISOString(),end_time:new Date(start.getTime()+hours*3600000).toISOString(),
        sequence_order:Math.max(0,...phases.map(phase=>phase.sequence_order))+1}).unwrap();
      showSnackbar('Termin dodano do Timeline. Umowa korzysta teraz z początku tej fazy.', 'success');
    } catch (error: any) {
      showSnackbar(error?.message || 'Nie udało się przenieść terminu na Timeline.', 'error');
    } finally { importContractPhaseLock.current = false; setImportingContractPhase(false); }
  };

  // A logistics save can change phase times, not only vehicle assignments.
  useEffect(() => {
    if (!eventId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        dispatch(eventPhasesApi.util.invalidateTags([{ type: 'Phases', id: eventId }]));
        dispatch(
          eventsApi.util.invalidateTags([
            { type: 'EventVehicles', id: eventId },
            { type: 'EventLogistics', id: eventId },
          ]),
        );
      }, 300);
    };
    const channel = supabase
      .channel(`event_travel_phases_${eventId}_${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'event_phases',
          filter: `event_id=eq.${eventId}`,
        },
        refresh,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'event_vehicles',
          filter: `event_id=eq.${eventId}`,
        },
        refresh,
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${eventId}` },
        refresh,
      )
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [eventId, dispatch]);

  const currentPhasesRef = useRef(phases);
  currentPhasesRef.current = phases;

  // Kontekst dnia: inne eventy ze wspólnymi ludźmi, autami albo miejscem; zajęcia ludzi i aut poza tym eventem.
  const [showContext, setShowContext] = useState(true);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(CONTEXT_KEY) === 'off') setShowContext(false);
    } catch {
      // Bez dostępu do pamięci przeglądarki — domyślnie widoczne.
    }
  }, []);
  const toggleContext = () => {
    setShowContext((value) => {
      try {
        window.localStorage.setItem(CONTEXT_KEY, value ? 'off' : 'on');
      } catch {
        // Wybór tylko do końca wizyty.
      }
      return !value;
    });
  };
  const contextRefreshKey = useMemo(
    () =>
      [
        phases.map((phase) => `${phase.id}:${phase.start_time}:${phase.end_time}`).join(','),
        phaseAssignments
          .map(({ assignments, vehicleAssignments }) =>
            [
              ...(assignments ?? []).map((a: any) => `${a?.employee_id}:${a?.assignment_start}:${a?.assignment_end}:${a?.invitation_status}`),
              ...(vehicleAssignments ?? []).map((v: any) => `${v?.vehicle_id}:${v?.assigned_start}:${v?.assigned_end}`),
            ].join(','),
          )
          .join(';'),
        eventEmployees.map((row: any) => `${row?.employee?.id}:${row?.status}`).join(','),
        eventVehicles.map((row: any) => `${row?.vehicle_id}:${row?.vehicle_available_from}:${row?.vehicle_available_until}`).join(','),
      ].join('|'),
    [phases, phaseAssignments, eventEmployees, eventVehicles],
  );
  const scheduleContext = useScheduleContext(eventId, contextRefreshKey, showContext);

  // Data refreshes must not recreate the subscription to the same table.
  useEffect(() => {
    if (!eventId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const channel = supabase
      .channel(`event_phase_vehicles_${eventId}_${crypto.randomUUID()}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'event_phase_vehicles',
      }, payload => {
        if (disposed) return;
        const phaseId = (payload.new as { phase_id?: string })?.phase_id
          || (payload.old as { phase_id?: string })?.phase_id;
        if (phaseId && !currentPhasesRef.current.some(phase => phase.id === phaseId)) return;
        // DELETE may contain only the primary key: refresh conservatively then.
        if (timer) return;
        timer = setTimeout(() => {
          timer = undefined;
          if (!disposed) dispatch(eventPhasesApi.util.invalidateTags(
            currentPhasesRef.current.map(phase => ({ type: 'PhaseVehicles' as const, id: phase.id })),
          ));
        }, 300);
      }).subscribe();
    return () => {
      disposed = true;
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [eventId, dispatch]);

  const timelineBounds = useMemo(() => {
    // Główne godziny wydarzenia to tylko agenda, ale timeline musi uwzględniać wszystkie fazy
    // (np. załadunek przed eventem, rozładunek po evencie)
    const eventStart = new Date(eventStartDate);
    const eventEnd = new Date(eventEndDate);

    if (phases.length === 0) {
      return { start: eventStart, end: eventEnd };
    }

    // Znajdź najwcześniejszą i najpóźniejszą fazę
    const phaseStarts = phases.map((p) => new Date(p.start_time).getTime());
    const phaseEnds = phases.map((p) => new Date(p.end_time).getTime());

    const earliestPhase = Math.min(...phaseStarts);
    const latestPhase = Math.max(...phaseEnds);

    // Uwzględnij też czasy przypisań pojazdów (assigned_start/assigned_end z phase_vehicles)
    const vehicleTimes: number[] = [];
    phaseAssignments.forEach((assignment) => {
      assignment.vehicleAssignments?.forEach((v: any) => {
        if (v.assigned_start) {
          vehicleTimes.push(new Date(v.assigned_start).getTime());
        }
        if (v.assigned_end) {
          vehicleTimes.push(new Date(v.assigned_end).getTime());
        }
      });
    });

    // Uwzględnij także pojazdy logistyczne z event_vehicles (vehicle_available_from/until)
    eventVehicles.forEach((ev: any) => {
      if (ev.vehicle_available_from) {
        vehicleTimes.push(new Date(ev.vehicle_available_from).getTime());
      }
      if (ev.vehicle_available_until) {
        vehicleTimes.push(new Date(ev.vehicle_available_until).getTime());
      }
    });

    const earliestVehicle = vehicleTimes.length > 0 ? Math.min(...vehicleTimes) : Infinity;
    const latestVehicle = vehicleTimes.length > 0 ? Math.max(...vehicleTimes) : -Infinity;

    // Kontekst dnia (inne eventy, zajęcia ludzi i aut tego samego dnia) — oś obejmuje także je.
    const extra = showContext ? contextRange(scheduleContext) : null;

    // Timeline pokazuje od najwcześniejszej fazy/pojazdu do najpóźniejszej
    const start = new Date(Math.min(earliestPhase, earliestVehicle, eventStart.getTime(), extra?.start ?? Infinity));
    const end = new Date(Math.max(latestPhase, latestVehicle, eventEnd.getTime(), extra?.end ?? -Infinity));

    // Dodaj bufor 15 minut (900000 ms) z lewej i prawej strony
    const BUFFER_MS = 15 * 60 * 1000; // 15 minut
    const bufferedStart = new Date(start.getTime() - BUFFER_MS);
    const bufferedEnd = new Date(end.getTime() + BUFFER_MS);

    return { start: bufferedStart, end: bufferedEnd };
  }, [eventStartDate, eventEndDate, phases, phaseAssignments, eventVehicles, showContext, scheduleContext]);

  const timelineContentWidth = useMemo(() => {
    if (zoomLevel === 'days') return '100%';
    const durationHours = Math.max(
      1,
      (timelineBounds.end.getTime() - timelineBounds.start.getTime()) / (60 * 60 * 1000),
    );
    const pixelsPerHour = zoomLevel === 'hours' ? 72 : 192;
    return `${Math.max(1200, Math.ceil(durationHours * pixelsPerHour))}px`;
  }, [timelineBounds, zoomLevel]);

  const phaseConflicts = useMemo(() => {
    const conflicts: Record<string, boolean> = {};
    phases.forEach((phase, index) => {
      const phaseStart = new Date(phase.start_time);
      const phaseEnd = new Date(phase.end_time);

      const hasConflict = phases.some((otherPhase, otherIndex) => {
        if (index === otherIndex) return false;
        const otherStart = new Date(otherPhase.start_time);
        const otherEnd = new Date(otherPhase.end_time);

        return (
          (phaseStart >= otherStart && phaseStart < otherEnd) ||
          (phaseEnd > otherStart && phaseEnd <= otherEnd) ||
          (phaseStart <= otherStart && phaseEnd >= otherEnd)
        );
      });

      conflicts[phase.id] = hasConflict;
    });
    return conflicts;
  }, [phases]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    requestAnimationFrame(() => {
      const target = zoomCenterRef.current * container.scrollWidth - container.clientWidth / 2;
      container.scrollLeft = Math.max(
        0,
        Math.min(target, container.scrollWidth - container.clientWidth),
      );
    });
  }, [zoomLevel]);

  const changeZoom = (nextZoom: ZoomLevel) => {
    const container = scrollContainerRef.current;
    if (container?.scrollWidth) {
      zoomCenterRef.current =
        (container.scrollLeft + container.clientWidth / 2) / container.scrollWidth;
    }
    setZoomLevel(nextZoom);
  };

  const zoomOrder: ZoomLevel[] = ['days', 'hours', 'quarter_hours'];
  const zoomIndex = zoomOrder.indexOf(zoomLevel);

  const handleTimelinePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-timeline-interactive="true"], button, input, select, textarea, a')) {
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) return;
    panStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: container.scrollLeft,
    };
    container.setPointerCapture(event.pointerId);
    setIsPanning(true);
  };

  const handleTimelinePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const pan = panStateRef.current;
    const container = scrollContainerRef.current;
    if (!pan || !container || pan.pointerId !== event.pointerId) return;
    event.preventDefault();
    container.scrollLeft = pan.startScrollLeft - (event.clientX - pan.startX);
  };

  const stopTimelinePan = (event: React.PointerEvent<HTMLDivElement>) => {
    const container = scrollContainerRef.current;
    if (container?.hasPointerCapture(event.pointerId)) {
      container.releasePointerCapture(event.pointerId);
    }
    panStateRef.current = null;
    setIsPanning(false);
  };

  const handlePhaseResizeDraft = (phaseId: string, newStart: Date, newEnd: Date) => {
    setDraftChanges((prev) => ({
      ...prev,
      [phaseId]: {
        start_time: newStart.toISOString(),
        end_time: newEnd.toISOString(),
      },
    }));
    setHasUnsavedChanges(true);
  };

  const handleSaveChanges = async () => {
    try {
      const promises = Object.entries(draftChanges).map(([phaseId, changes]) =>
        updatePhase({
          id: phaseId,
          ...changes,
        }).unwrap(),
      );

      await Promise.all(promises);
      showSnackbar('Zmiany zapisane pomyślnie', 'success');
      setDraftChanges({});
      setHasUnsavedChanges(false);
    } catch (error: any) {
      showSnackbar(error.message || 'Błąd podczas zapisywania zmian', 'error');
    }
  };

  const handleDiscardChanges = () => {
    setDraftChanges({});
    setHasUnsavedChanges(false);
    showSnackbar('Zmiany odrzucone', 'info');
  };

  const handlePhaseDelete = async (phaseId: string) => {
    const confirmed = await showConfirm({
      title: 'Usuń fazę',
      message: 'Czy na pewno chcesz usunąć tę fazę? Wszystkie przypisania zostaną utracone.',
      confirmText: 'Usuń',
      cancelText: 'Anuluj',
    });

    if (confirmed) {
      try {
        await deletePhase(phaseId).unwrap();
        showSnackbar('Faza usunięta', 'success');
        if (selectedPhase?.id === phaseId) {
          setSelectedPhase(null);
          setShowResourcePanel(false);
        }
      } catch (error: any) {
        showSnackbar(error.message || 'Błąd podczas usuwania fazy', 'error');
      }
    }
  };

  const handlePhaseClick = (phase: EventPhase) => {
    setSelectedPhase(phase);
    setShowResourcePanel(true);
  };

  const handlePhaseDoubleClick = (phase: EventPhase) => {
    setSelectedPhase(phase);
    setShowResourcePanel(false);
    setShowEditModal(true);
  };

  const zoomLevels: { value: ZoomLevel; label: string }[] = [
    { value: 'days', label: 'Całość' },
    { value: 'hours', label: 'Godziny' },
    { value: 'quarter_hours', label: '15 min' },
  ];

  const resourceFilters: { value: ResourceFilter; label: string }[] = [
    { value: 'all', label: 'Wszystkie zasoby' },
    { value: 'selected', label: 'Tylko wybrane' },
    { value: 'event', label: 'Z tego eventu' },
  ];

  const hasConflicts = Object.values(phaseConflicts).some((c) => c);

  // Merge original phases with draft changes for display
  const displayPhases = useMemo(() => {
    return phases.map((phase) => {
      const draft = draftChanges[phase.id];
      if (draft) {
        return { ...phase, ...draft };
      }
      return phase;
    });
  }, [phases, draftChanges]);
  const visiblePhases = displayPhases.filter(
    (phase) => showWarehousePhases || !isWarehousePhase(phase),
  );

  // Prepare employees data (extract from both old and new assignments)
  const employees = useMemo(() => {
    const employeeMap = new Map();

    // Add employees from event assignments (old system)
    eventEmployees.forEach((assignment: any) => {
      if (assignment.employee) {
        employeeMap.set(assignment.employee.id, assignment.employee);
      }
    });

    // Add employees from phase assignments (new system)
    phaseAssignments.forEach((phaseData) => {
      phaseData.assignments.forEach((assignment: any) => {
        if (assignment.employee && !employeeMap.has(assignment.employee.id)) {
          employeeMap.set(assignment.employee.id, assignment.employee);
        }
      });
    });

    const result = Array.from(employeeMap.values()).filter((emp: any) => emp);
    return result;
  }, [eventEmployees, phaseAssignments]);

  // Kolizje i przejazdy ludzi i aut tego eventu wobec innych eventów tego dnia (lista nad osią).
  const scheduleIssueGroups = useMemo(() => {
    if (!showContext || (!scheduleContext.people.length && !scheduleContext.vehicles.length)) return [];
    const people = new Map<string, ScheduleSpan[]>();
    const vehicles = new Map<string, ScheduleSpan[]>();
    phaseAssignments.forEach(({ phase, assignments, vehicleAssignments }) => {
      (assignments ?? []).forEach((a: any) => {
        if (!a?.employee_id || a.invitation_status === 'rejected') return;
        const start = timeOf(a.assignment_start || a.phase_work_start || phase.start_time);
        const end = timeOf(a.assignment_end || a.phase_work_end || phase.end_time);
        if (start == null || end == null) return;
        people.set(a.employee_id, [...(people.get(a.employee_id) ?? []), { start, end }]);
      });
      (vehicleAssignments ?? []).forEach((v: any) => {
        const start = timeOf(v?.assigned_start || phase.start_time);
        const end = timeOf(v?.assigned_end || phase.end_time);
        if (!v?.vehicle_id || start == null || end == null) return;
        vehicles.set(v.vehicle_id, [...(vehicles.get(v.vehicle_id) ?? []), { start, end }]);
      });
    });
    const groups: Array<{ id: string; name: string; issues: ReturnType<typeof personIssues> }> = [];
    people.forEach((spans, id) => {
      const issues = personIssues(id, spans, scheduleContext);
      const employee = employees.find((emp: any) => emp?.id === id);
      if (issues.length) groups.push({ id, name: personLabel(employee) || 'Pracownik', issues });
    });
    eventVehicles.forEach((row: any) => {
      if (!row?.vehicle_id || row.status === 'cancelled') return;
      // Auto w kilku fazach — jeden ciągły czas od pierwszej do ostatniej (jak wiersz auta na osi); bez faz — dostępność z logistyki.
      const phased = vehicles.get(row.vehicle_id);
      const from = phased ? Math.min(...phased.map((span) => span.start)) : timeOf(row.vehicle_available_from);
      const to = phased ? Math.max(...phased.map((span) => span.end)) : timeOf(row.vehicle_available_until);
      if (from == null || to == null) return;
      const issues = vehicleIssues(row.vehicle_id, [{ start: from, end: to }], scheduleContext);
      if (issues.length) groups.push({ id: row.vehicle_id, name: vehicleLabel(row) || 'Auto', issues });
    });
    return groups;
  }, [showContext, scheduleContext, phaseAssignments, employees, eventVehicles]);
  const contextPersonName = (id: string) => {
    const employee = employees.find((emp: any) => emp?.id === id);
    return employee ? personLabel(employee) || null : null;
  };
  const contextVehicleName = (id: string) => vehicleLabel(eventVehicles.find((row: any) => row?.vehicle_id === id));
  const contextIssueCount = scheduleIssueGroups.reduce((total, group) => total + group.issues.length, 0);

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="text-[#e5e4e2]/60">Ładowanie faz...</div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d3bb73]/10 bg-[#1c1f33] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Clock className="h-5 w-5 text-[#d3bb73]" />
          <h2 className="text-lg font-semibold text-[#e5e4e2]">Fazy Eventu</h2>
          <span className="rounded-full bg-[#d3bb73]/20 px-3 py-1 text-xs font-medium text-[#d3bb73]">
            {phases.length}
          </span>
          {hasConflicts && (
            <div className="flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1">
              <AlertCircle className="h-3.5 w-3.5 text-red-400" />
              <span className="text-xs text-red-400">Nakładające się fazy!</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-[#e5e4e2]/70">
            <input
              type="checkbox"
              checked={showWarehousePhases}
              onChange={(event) => setShowWarehousePhases(event.target.checked)}
              className="accent-[#d3bb73]"
            />
            Pokaż załadunek i rozładunek
          </label>
          <button
            type="button"
            className="rounded-lg bg-[#d3bb73]/10 px-3 py-2 text-xs text-[#d3bb73]"
            disabled={applyingTravel}
            onClick={async () => {
              if (applyingTravelRef.current) return;
              applyingTravelRef.current = true;
              setApplyingTravel(true);
              try {
                const estimate = eventTravelMinutes(eventVehicles);
                let count = 0;
                const types = phaseTypes.map((type) => {
                  const rank = phaseRank(type);
                  const minutes =
                    rank === 2 ? estimate.outbound : rank === 6 ? estimate.inbound : null;
                  return minutes ? { ...type, default_duration_hours: minutes / 60 } : type;
                });
                const current = [...displayPhases];
                for (const template of flexiblePhases) {
                  const rank = template.key === 'outbound' ? 2 : 6;
                  const minutes = rank === 2 ? estimate.outbound : estimate.inbound;
                  if (
                    !minutes ||
                    current.some(
                      (p) =>
                        phaseRank(p.phase_type || { name: p.name, sequence_priority: 0 }) === rank,
                    )
                  )
                    continue;
                  const type = types.find((t) => phaseRank(t) === rank);
                  if (!type) continue;
                  const times = suggestPhaseTimes(
                    type,
                    types,
                    current,
                    eventStartDate,
                    eventEndDate,
                  );
                  if (!times) continue;
                  const created = await createPhase({
                    event_id: eventId,
                    phase_type_id: type.id,
                    name: template.name,
                    description: template.description || undefined,
                    start_time: times.start,
                    end_time: times.end,
                    sequence_order: current.length + 1,
                  }).unwrap();
                  current.push({ ...created, phase_type: type });
                  count++;
                  await removeFlexible({ eventId, key: template.key, name: null }).unwrap();
                }
                for (const phase of displayPhases) {
                  const rank = phaseRank(
                    phase.phase_type || { name: phase.name, sequence_priority: 0 },
                  );
                  const minutes =
                    rank === 2 ? estimate.outbound : rank === 6 ? estimate.inbound : null;
                  if (!minutes) continue;
                  const start = new Date(phase.start_time);
                  const end = new Date(start.getTime() + minutes * 60000);
                  handlePhaseResizeDraft(phase.id, start, end);
                  count++;
                }
                showSnackbar(
                  count
                    ? 'Czasy pobrane z logistyki. Fazy są na osi. Sprawdź godziny i zapisz zmiany harmonogramu.'
                    : !estimate.outbound && !estimate.inbound
                      ? 'Brak zapisanej estymacji trasy. Oblicz trasę i zapisz pojazd w Logistyce.'
                      : 'Czas trasy jest dostępny. Dodaj Dojazd lub Powrót — formularz pobierze estymację.',
                  count ? 'success' : 'warning',
                );
              } catch (error: any) {
                showSnackbar(
                  error.message || 'Nie udało się zastosować czasów przejazdu.',
                  'error',
                );
              } finally {
                applyingTravelRef.current = false;
                setApplyingTravel(false);
              }
            }}
          >
            Zastosuj czasy przejazdu z logistyki
          </button>
          {/* Draft Changes Actions */}
          {hasUnsavedChanges && (
            <>
              <button
                onClick={handleSaveChanges}
                className="flex items-center gap-2 rounded-lg border border-green-500/30 bg-green-500/20 px-4 py-1.5 text-sm font-medium text-green-400 transition-colors hover:bg-green-500/30"
              >
                <Save className="h-4 w-4" />
                Zapisz zmiany
              </button>
              <button
                onClick={handleDiscardChanges}
                className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/20 px-4 py-1.5 text-sm font-medium text-red-400 transition-colors hover:bg-red-500/30"
              >
                <RotateCcw className="h-4 w-4" />
                Odrzuć
              </button>
            </>
          )}

          {/* Inne eventy tego dnia */}
          <button
            type="button"
            onClick={toggleContext}
            aria-pressed={showContext}
            title="Inne eventy tego dnia ze wspólnymi ludźmi, autami albo miejscem — półprzezroczyste, tylko do odczytu"
            className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors ${
              showContext
                ? 'border-[#d3bb73]/40 bg-[#d3bb73]/10 text-[#d3bb73]'
                : 'border-[#d3bb73]/20 bg-[#0f1119] text-[#e5e4e2]/60 hover:border-[#d3bb73]/40'
            }`}
          >
            <Layers className="h-4 w-4" />
            Inne eventy
            {showContext && scheduleContext.events.length > 0 && (
              <span className="rounded-full bg-[#d3bb73]/20 px-1.5 text-[11px] font-medium">
                {scheduleContext.events.length}
              </span>
            )}
            {showContext && contextIssueCount > 0 && (
              <span className="rounded-full bg-red-500 px-1.5 text-[11px] font-semibold text-white" title="Kolizje i za mało czasu na przejazd">
                {contextIssueCount}
              </span>
            )}
          </button>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] p-1">
            <button
              type="button"
              onClick={() => changeZoom(zoomOrder[Math.max(0, zoomIndex - 1)])}
              disabled={zoomIndex === 0}
              className="rounded p-1.5 text-[#e5e4e2]/70 transition-colors hover:bg-[#d3bb73]/10 hover:text-[#e5e4e2] disabled:cursor-not-allowed disabled:opacity-25"
              title="Oddal widok"
              aria-label="Oddal widok timeline"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            {zoomLevels.map((level) => (
              <button
                key={level.value}
                onClick={() => changeZoom(level.value)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                  zoomLevel === level.value
                    ? 'bg-[#d3bb73] text-[#1c1f33]'
                    : 'text-[#e5e4e2]/60 hover:bg-[#d3bb73]/10 hover:text-[#e5e4e2]'
                }`}
              >
                {level.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => changeZoom(zoomOrder[Math.min(zoomOrder.length - 1, zoomIndex + 1)])}
              disabled={zoomIndex === zoomOrder.length - 1}
              className="rounded p-1.5 text-[#e5e4e2]/70 transition-colors hover:bg-[#d3bb73]/10 hover:text-[#e5e4e2] disabled:cursor-not-allowed disabled:opacity-25"
              title="Zbliż widok"
              aria-label="Zbliż widok timeline"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          {/* Resource Filter */}
          <div className="relative">
            <button
              onClick={() => setShowFilterMenu(!showFilterMenu)}
              className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-1.5 text-sm text-[#e5e4e2]/80 transition-colors hover:border-[#d3bb73]/40 hover:bg-[#0f1119]"
            >
              <Filter className="h-4 w-4" />
              {resourceFilters.find((f) => f.value === resourceFilter)?.label}
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {showFilterMenu && (
              <div className="absolute right-0 top-full z-10 mt-1 w-48 rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] py-1 shadow-xl">
                {resourceFilters.map((filter) => (
                  <button
                    key={filter.value}
                    onClick={() => {
                      setResourceFilter(filter.value);
                      setShowFilterMenu(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-sm transition-colors ${
                      resourceFilter === filter.value
                        ? 'bg-[#d3bb73]/20 text-[#d3bb73]'
                        : 'text-[#e5e4e2]/80 hover:bg-[#d3bb73]/10'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Add Phase Button */}
          {displayPhases.length > 0 && (
            <button
              onClick={() => setShowQuickEmployeeModal(true)}
              className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/30 bg-[#0f1119] px-4 py-1.5 text-sm font-medium text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/10"
            >
              <UserPlus className="h-4 w-4" />
              Dodaj do timeline
            </button>
          )}

          <button
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 rounded-lg border border-[#d3bb73]/30 bg-[#d3bb73] px-4 py-1.5 text-sm font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90"
          >
            <Plus className="h-4 w-4" />
            Dodaj Fazę
          </button>
        </div>
      </div>

      <div className="border-b border-white/5 bg-white/[0.025] px-4 py-3">
        <p className="text-sm font-medium text-[#e5e4e2]">Terminy montażu i demontażu w umowie</p>
        <p className="mt-1 text-xs text-[#e5e4e2]/60">Umowa pobiera początek najwcześniejszej fazy danego rodzaju. Zmieniaj godziny na osi i zapisz Timeline; wcześniej wystawione dokumenty zachowują swoją treść.</p>
        <div className="mt-3 flex flex-wrap gap-4">
          {contractSchedule.map(item => <div key={item.key} className="flex flex-wrap items-center gap-2 text-sm text-[#e5e4e2]">
            <span>{item.label}: {item.phase ? new Date(item.phase.start_time).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw'}) : item.legacy ? `${new Date(item.legacy).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw'})} — wcześniejszy termin umowy` : 'Brak fazy w Timeline'}</span>
            {item.phase ? <button type="button" onClick={()=>{setSelectedPhase(item.phase!);setShowEditModal(true);}} className="text-xs text-[#d3bb73]">Edytuj fazę</button>
              : item.legacy && item.type ? <button type="button" disabled={importingContractPhase || isLoading} onClick={()=>void importContractPhase(item)} className="text-xs text-[#d3bb73] disabled:opacity-40">Dodaj do Timeline ({item.type.default_duration_hours} godz.)</button>
              : <button type="button" onClick={()=>setShowAddModal(true)} className="text-xs text-[#d3bb73]">Dodaj fazę</button>}
          </div>)}
        </div>
      </div>

      {showContext && <ScheduleIssuesPanel groups={scheduleIssueGroups} />}

      {/* Timeline View */}
      {phases.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-12">
          <Clock className="h-16 w-16 text-[#e5e4e2]/20" />
          <div className="text-center">
            <h3 className="mb-2 text-lg font-medium text-[#e5e4e2]">
              Brak faz o stałych terminach
            </h3>
            <p className="mb-4 text-sm text-[#e5e4e2]/60">
              Podziel event na fazy (montaż, realizacja, demontaż)
            </p>
            <button
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#d3bb73]/30 bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#1c1f33] transition-colors hover:bg-[#d3bb73]/90"
            >
              <Plus className="h-4 w-4" />
              Dodaj fazę
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col bg-[#0f1119]">
          {/* Scrollowalny kontener (X i Y) */}
          <div
            ref={scrollContainerRef}
            onPointerDown={handleTimelinePointerDown}
            onPointerMove={handleTimelinePointerMove}
            onPointerUp={stopTimelinePan}
            onPointerCancel={stopTimelinePan}
            className={`flex-1 overflow-x-auto overflow-y-auto ${
              isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'
            }`}
          >
            <div
              style={{
                width: timelineContentWidth,
                minWidth: '100%',
                paddingBottom: '24px',
              }}
            >
              {/* Main Phase Timeline */}
              <div className="mb-6">
                <div className="mb-2 flex items-center justify-between gap-4 px-6">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-[#e5e4e2]/70">
                    Fazy Główne
                  </h3>
                  <span className="flex items-center gap-1.5 text-[11px] text-[#e5e4e2]/40">
                    <MoveHorizontal className="h-3.5 w-3.5" />
                    Przeciągnij tło, aby przesunąć widok · przeciągnij fazę, aby zmienić czas ·
                    prawy klik edytuje
                  </span>
                </div>
                <PhaseTimelineView
                  phases={visiblePhases}
                  timelineBounds={timelineBounds}
                  zoomLevel={zoomLevel}
                  selectedPhase={selectedPhase}
                  phaseConflicts={phaseConflicts}
                  onPhaseClick={handlePhaseClick}
                  onPhaseDoubleClick={handlePhaseDoubleClick}
                  onPhaseContextMenu={handlePhaseDoubleClick}
                  onPhaseResize={handlePhaseResizeDraft}
                  onPhaseDelete={handlePhaseDelete}
                  eventStartDate={eventStartDate}
                  eventEndDate={eventEndDate}
                />
              </div>

              {showContext && (
                <ScheduleContextLanes
                  context={scheduleContext}
                  timelineBounds={timelineBounds}
                  personName={contextPersonName}
                  vehicleName={contextVehicleName}
                />
              )}

              {/* Separator between main phases and resources */}
              <div className="mx-6 my-6 border-t-2 border-[#d3bb73]/30"></div>

              {/* Resource Timeline */}
              <div className="mb-2 px-6">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-[#e5e4e2]/70">
                  Zasoby Eventu
                </h3>
              </div>
              <div className="mt-2">
                <ResourceTimeline
                  eventId={eventId}
                  phases={displayPhases}
                  phaseAssignments={phaseAssignments}
                  timelineBounds={timelineBounds}
                  zoomLevel={zoomLevel}
                  employees={employees}
                  vehicles={eventVehicles}
                  equipment={eventEquipment}
                  scheduleContext={showContext ? scheduleContext : null}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Phase Assignments Loader - pobiera dane w tle */}
      <PhaseAssignmentsLoader
        phases={phases}
        onAllDataLoaded={(next) => {
          setPhaseAssignments((prev) => {
            // jeśli loader daje w kółko te same dane, to zatrzymasz re-render
            const prevStr = JSON.stringify(prev);
            const nextStr = JSON.stringify(next);
            return prevStr === nextStr ? prev : next;
          });
        }}
      />

      {/* Add Phase Modal */}
      <AddPhaseModal
        travelEstimates={eventTravelMinutes(eventVehicles)}
        onCreated={(typeName) => {
          if (['załadunek', 'rozładunek'].includes(typeName.trim().toLocaleLowerCase('pl-PL'))) {
            setShowWarehousePhases(true);
          }
        }}
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        eventId={eventId}
        eventStartDate={eventStartDate}
        eventEndDate={eventEndDate}
        existingPhases={phases}
      />

      {/* Edit Phase Modal */}
      <EditPhaseModal
        open={showEditModal}
        onClose={() => {
          setShowEditModal(false);
          setSelectedPhase(null);
        }}
        phase={selectedPhase}
      />

      {displayPhases.length > 0 && (
        <AddPhaseAssignmentModal
          open={showQuickEmployeeModal}
          onClose={() => setShowQuickEmployeeModal(false)}
          phase={selectedPhase || displayPhases[0]}
          eventId={eventId}
        />
      )}

      {/* Resource Panel */}
      {showResourcePanel && selectedPhase && (
        <PhaseResourcesPanel
          phase={selectedPhase}
          eventId={eventId}
          onClose={() => {
            setShowResourcePanel(false);
            setSelectedPhase(null);
          }}
          resourceFilter={resourceFilter}
        />
      )}
    </div>
  );
};
