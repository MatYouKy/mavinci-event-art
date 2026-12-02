import { canView, canCreateInquiry } from '../lib/permissions';
import { useOperationalStages } from '../hooks/useOperationalStages';
import { OPERATIONAL_LABELS, usesOperationalStages } from '../lib/operationalStages';
import { useFocusEffect } from '@react-navigation/native';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { Calendar, DateData, LocaleConfig } from 'react-native-calendars';

LocaleConfig.locales['pl'] = {
  monthNames: [
    'Styczeń',
    'Luty',
    'Marzec',
    'Kwiecień',
    'Maj',
    'Czerwiec',
    'Lipiec',
    'Sierpień',
    'Wrzesień',
    'Październik',
    'Listopad',
    'Grudzień',
  ],
  monthNamesShort: [
    'Sty',
    'Lut',
    'Mar',
    'Kwi',
    'Maj',
    'Cze',
    'Lip',
    'Sie',
    'Wrz',
    'Paź',
    'Lis',
    'Gru',
  ],
  dayNames: ['Niedziela', 'Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota'],
  dayNamesShort: ['Nd', 'Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb'],
  today: 'Dziś',
};
LocaleConfig.defaultLocale = 'pl';
import { Feather } from '@expo/vector-icons';
import { colors, spacing, typography } from '../theme';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import PermissionGate from '../components/PermissionGate';
import EventDetailScreen from './EventDetailScreen';
import TaskDetailScreen from './TaskDetailScreen';
import NewInquiryModal from './NewInquiryModal';
import SpecialDayNotice from '../components/SpecialDayNotice';
import WorkingTimeSheet from '../components/WorkingTimeSheet';
import { usePublicHolidays } from '../hooks/usePublicHolidays';
import { toISODate } from '../lib/publicHolidays';
import { calendarDayKeys } from '../lib/calendarDays';
import { STATUS_COLORS, STATUS_LABELS } from './EventsScreen';
import {
  SALES_COLLEAGUE_BADGE_LABEL,
  fetchSalesColleagueEvents,
  seesSalesColleagueEvents,
} from '../lib/salesColleagueEvents';
import MeetingsScreen from './MeetingsScreen';

interface CalendarEvent {
  id: string;
  name: string;
  event_date: string;
  event_end_date: string | null;
  status: string;

  location?: string;
  creator_name?: string | null;

  category_id?: string | null;
  category_name?: string | null;
  category_color?: string | null;
  category_icon_svg?: string | null;

  is_meeting?: boolean;
  is_inquiry?: boolean;
  /** Sprzedane wydarzenie innego sprzedawcy — po otwarciu tylko podgląd sprzedaży. */
  is_sales_colleague?: boolean;
}

const CALENDAR_EVENT_SELECT = `
            id,
            name,
            event_date,
            event_end_date,
            status,
            location,
            category_id,
            creator:employees!created_by(
              name,
              surname
            ),
            category:event_categories!category_id(
              id,
              name,
              color,
              icon:custom_icons!icon_id(
                svg_code
              )
            )
          `;

const mapCalendarEvent = (event: any): CalendarEvent => ({
  id: event.id,
  name: event.name,
  event_date: event.event_date,
  event_end_date: event.event_end_date,
  status: event.status,
  location: event.location,
  creator_name: event.creator
    ? [event.creator.name, event.creator.surname].filter(Boolean).join(' ')
    : null,

  category_id: event.category_id,
  category_name: event.category?.name ?? 'Event',
  category_color: event.category?.color ?? colors.primary.gold,
  category_icon_svg: event.category?.icon?.svg_code ?? null,

  is_meeting: false,
  is_inquiry: false,
});

function CalendarContent({ onEventPress }: { onEventPress: (eventId: CalendarEvent) => void }) {
  const { employee } = useAuth();
  const canViewInquiries = canView(employee, 'inquiries');
  const canAddInquiry = canCreateInquiry(employee);
  const { width, height } = useWindowDimensions();
  const isWideLayout = width > height && width >= 768;
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const operational = usesOperationalStages(employee);
  const {stage: displayStatus} = useOperationalStages(events.filter(e=>!e.is_meeting&&!e.is_inquiry), operational);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(toISODate(new Date()));
  const [visibleMonth, setVisibleMonth] = useState(toISODate(new Date()).slice(0, 7));
  const holidays = usePublicHolidays(`${visibleMonth}-01`);
  // Dni robocze, wymiar czasu pracy i święta — pod ikoną (i) przy nazwie miesiąca, nie na stałe pod kalendarzem.
  const [workInfoOpen, setWorkInfoOpen] = useState(false);
  const visibleYear = Number(visibleMonth.slice(0, 4));
  const visibleMonthNumber = Number(visibleMonth.slice(5, 7));
  const [inquiryModalVisible, setInquiryModalVisible] = useState(false);

  const fetchEvents = useCallback(async () => {
    if (!employee?.id) return;

    setIsLoading(true);

    try {
      let allEvents: CalendarEvent[] = [];

      // ==========================================
      // Pobierz ID wydarzeń przypisanych i własnych
      // ==========================================

      const [{ data: assignedRows }, { data: ownRows }, warehouseRows] = await Promise.all([
        supabase.from('employee_assignments').select('event_id').eq('employee_id', employee.id),

        supabase.from('events').select('id').eq('created_by', employee.id),
        employee.permissions?.includes('equipment_manage')
          ? supabase.from('events').select('id').in('status', ['offer_accepted','in_preparation','ready_for_live','in_progress','completed','invoiced','settled'])
          : Promise.resolve({ data: [], error: null }),
      ]);

      const eventIds = [
        ...(assignedRows ?? []).map((r) => r.event_id),
        ...(ownRows ?? []).map((r) => r.id),
        ...(warehouseRows.data ?? []).map((r) => r.id),
      ].filter(Boolean);

      const uniqueEventIds = [...new Set(eventIds)];

      // ==========================================
      // Pobierz wydarzenia wraz z kategoriami
      // ==========================================

      if (uniqueEventIds.length > 0) {
        const { data: eventData, error } = await supabase
          .from('events')
          .select(CALENDAR_EVENT_SELECT)
          .in('id', uniqueEventIds);

        if (error) {
          console.error(error);
        }

        if (eventData) {
          allEvents = eventData.map(mapCalendarEvent);
        }
      }

      // Sprzedane wydarzenia innych sprzedawców (zajęte terminy) — jak w kalendarzu CRM; wyłącznie z RPC
      // get_sales_colleague_events (wiersza `events` inny sprzedawca nie czyta), z flagą sales_colleague.
      if (seesSalesColleagueEvents(employee)) {
        const known = new Set(allEvents.map((event) => event.id));
        for (const colleague of await fetchSalesColleagueEvents()) {
          if (known.has(colleague.id)) continue;
          allEvents.push({
            id: colleague.id,
            name: colleague.name,
            event_date: colleague.event_date,
            event_end_date: colleague.event_end_date,
            status: colleague.status,
            location: colleague.location ?? undefined,
            creator_name: colleague.sold_by.length ? colleague.sold_by.join(', ') : null,
            category_id: colleague.category?.id ?? null,
            category_name: colleague.category?.name ?? 'Event',
            category_color: colleague.category?.color ?? colors.primary.gold,
            category_icon_svg: null,
            is_meeting: false,
            is_inquiry: false,
            is_sales_colleague: colleague.sales_colleague,
          });
        }
      }

      // ==========================================
      // Spotkania utworzone przeze mnie
      // ==========================================

      const { data: meetings } = await supabase
        .from('meetings')
        .select('id, title, datetime_start, datetime_end, location_text, recurrence_days')
        .is('deleted_at', null)
        .eq('created_by', employee.id);

      if (meetings) {
        for (const m of meetings) {
          allEvents.push({
            id: m.id,
            name: m.title ?? 'Spotkanie',
            event_date: m.datetime_start,
            event_end_date: m.datetime_end,
            status: 'meeting',
            location: m.location_text ?? undefined,

            category_name: m.recurrence_days ? 'Spotkanie cykliczne' : 'Spotkanie',
            category_color: '#8B5CF6',
            category_icon_svg: null,

            is_meeting: true,
            is_inquiry: false,
          });
        }
      }

      // ==========================================
      // Spotkania, na które jestem zaproszony
      // ==========================================

      const { data: participantRows } = await supabase
        .from('meeting_participants')
        .select('meeting_id')
        .eq('employee_id', employee.id);

      if (participantRows?.length) {
        const existingMeetingIds = new Set(allEvents.filter((e) => e.is_meeting).map((e) => e.id));

        const meetingIds = participantRows
          .map((r) => r.meeting_id)
          .filter((id) => !existingMeetingIds.has(id));

        if (meetingIds.length) {
          const { data: participantMeetings } = await supabase
            .from('meetings')
            .select('id, title, datetime_start, datetime_end, location_text, recurrence_days')
            .is('deleted_at', null)
            .in('id', meetingIds);

          if (participantMeetings) {
            for (const m of participantMeetings) {
              allEvents.push({
                id: m.id,
                name: m.title ?? 'Spotkanie',
                event_date: m.datetime_start,
                event_end_date: m.datetime_end,
                status: 'meeting',
                location: m.location_text ?? undefined,

                category_name: m.recurrence_days ? 'Spotkanie cykliczne' : 'Spotkanie',
                category_color: '#8B5CF6',
                category_icon_svg: null,

                is_meeting: true,
                is_inquiry: false,
              });
            }
          }
        }
      }

      // ==========================================
      // Zapytania
      // ==========================================

      const { data: inquiryTasks } = canViewInquiries ? await supabase
        .from('tasks')
        .select('id, title, due_date, inquiry_details')
        .eq('is_inquiry', true)
        .neq('board_column', 'completed')
        .not('due_date', 'is', null) : { data: null };

      if (inquiryTasks) {
        for (const t of inquiryTasks) {
          allEvents.push({
            id: `inquiry-${t.id}`,
            name: t.title || 'Zapytanie',
            event_date: t.due_date!,
            event_end_date: null,
            status: 'inquiry',
            location: t.inquiry_details?.location_text ?? undefined,

            category_name: 'Zapytanie',
            category_color: '#3b82f6',
            category_icon_svg: null,

            is_meeting: false,
            is_inquiry: true,
          });
        }
      }

      const mine = await supabase.rpc('get_my_realizations');
      const merged = new Map(allEvents.map(e=>[e.id,e]));
      for(const row of mine.data||[]) if(!merged.has(row.id)) merged.set(row.id,row);
      setEvents([...merged.values()]);
    } catch (error) {
      console.error('Error fetching calendar events:', error);
    } finally {
      setIsLoading(false);
    }
  }, [employee?.id, employee?.permissions, employee?.role, employee?.access_level, canViewInquiries]);

  useFocusEffect(useCallback(() => { void fetchEvents(); }, [fetchEvents]));
  useEffect(() => {
    if (!employee?.permissions?.includes('equipment_manage')) return;
    const channel = supabase.channel('warehouse-events-'+Math.random()).on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, () => { void fetchEvents(); }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [fetchEvents, employee?.permissions]);

  const markedDates = useMemo(() => {
    const marks: Record<string, any> = {};

    for (const event of events) {
      if (!event.event_date) continue;

      const color =
      event.category_color ||
      STATUS_COLORS[event.status] ||
      colors.primary.gold;

      // Dni jak w kalendarzu CRM i na Macu (`calendarDayKeys`): data lokalna, wydarzenie wielodniowe na każdym swoim dniu,
      // noc kończąca się najpóźniej o 5:00 należy do dnia rozpoczęcia.
      for (const date of calendarDayKeys(event.event_date, event.event_end_date)) {
        if (!marks[date]) {
          marks[date] = { dots: [{ color }] };
        } else if (marks[date].dots.length < 3) {
          marks[date].dots.push({ color });
        }
      }
    }

    // Dni ustawowo wolne — czerwona kropka (jak czerwone oznaczenie w kalendarzu CRM).
    holidays.forEach((holiday, date) => {
      const existing = marks[date]?.dots || [];
      marks[date] = { ...marks[date], dots: [{ key: 'holiday', color: colors.status.error }, ...existing].slice(0, 3) };
    });

    if (selectedDate) {
      marks[selectedDate] = {
        ...marks[selectedDate],
        selected: true,
        selectedColor: colors.primary.gold + '33',
      };
    }

    return marks;
  }, [events, selectedDate, holidays]);

  const eventsForSelectedDate = useMemo(() => {
    if (!selectedDate) return [];
    return events
      .filter((e) => Boolean(e.event_date) && calendarDayKeys(e.event_date, e.event_end_date).includes(selectedDate))
      .sort((a, b) => new Date(a.event_date).getTime() - new Date(b.event_date).getTime());
  }, [events, selectedDate]);

  const renderEvent = ({ item }: { item: CalendarEvent }) => {
    const badgeColor = item.category_color || STATUS_COLORS[item.status] || colors.text.tertiary;

    const badgeLabel = operational && !item.is_meeting && !item.is_inquiry ? OPERATIONAL_LABELS[displayStatus(item)] : item.category_name || STATUS_LABELS[item.status] || 'Event';

    const time = new Date(item.event_date).toLocaleTimeString('pl-PL', {
      hour: '2-digit',
      minute: '2-digit',
    });

    return (
      <TouchableOpacity
        style={styles.eventCard}
        activeOpacity={0.7}
        onPress={() => onEventPress(item)}
      >
        <View
          style={[
            styles.eventIndicator,
            {
              backgroundColor: badgeColor,
            },
          ]}
        />

        <View style={styles.eventContent}>
          <Text style={styles.eventTime}>{time}</Text>

          <Text style={styles.eventTitle} numberOfLines={1}>
            {item.name}
          </Text>

          {item.location && (
            <View style={styles.eventLocationRow}>
              <Feather name="map-pin" size={12} color={colors.text.tertiary} />

              <Text style={styles.eventLocation} numberOfLines={1}>
                {item.location}
              </Text>
            </View>
          )}

          {item.creator_name && (
            <View style={styles.eventLocationRow}>
              <Feather name="user" size={12} color={colors.text.tertiary} />

              <Text style={styles.eventLocation} numberOfLines={1}>
                {item.creator_name}
              </Text>
            </View>
          )}

          <View style={styles.eventStatusRow}>
            {item.is_sales_colleague && (
              <View style={styles.colleagueBadge} accessibilityLabel={`${SALES_COLLEAGUE_BADGE_LABEL} — podgląd sprzedaży`}>
                <Feather name="eye" size={10} color={colors.text.tertiary} />
                <Text style={styles.colleagueBadgeText}>{SALES_COLLEAGUE_BADGE_LABEL}</Text>
              </View>
            )}
            <View
              style={[
                styles.statusBadge,
                {
                  backgroundColor: `${badgeColor}22`,
                  borderColor: `${badgeColor}55`,
                },
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  {
                    color: badgeColor,
                  },
                ]}
              >
                {badgeLabel}
              </Text>
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary.gold} />
      </View>
    );
  }

  return (
    <View style={[styles.container, isWideLayout && styles.containerRow]}>
      <View style={isWideLayout ? styles.calendarColumn : undefined}>
        <Calendar
        firstDay={1}
        current={selectedDate}
        onDayPress={(day: DateData) => setSelectedDate(day.dateString)}
        onMonthChange={(month: DateData) => setVisibleMonth(month.dateString.slice(0, 7))}
        markingType="multi-dot"
        markedDates={markedDates}
        theme={{
          backgroundColor: colors.background.primary,
          calendarBackground: colors.background.primary,
          textSectionTitleColor: colors.text.secondary,
          selectedDayBackgroundColor: colors.primary.gold,
          selectedDayTextColor: '#000',
          todayTextColor: colors.primary.gold,
          dayTextColor: colors.text.primary,
          textDisabledColor: colors.text.tertiary + '66',
          monthTextColor: colors.text.primary,
          arrowColor: colors.primary.gold,
          textDayFontWeight: '500',
          textMonthFontWeight: '700',
          textDayHeaderFontWeight: '600',
        }}
        renderHeader={() => (
          <View style={styles.monthHeader}>
            <Text allowFontScaling={false} style={styles.monthTitle}>
              {LocaleConfig.locales.pl.monthNames[visibleMonthNumber - 1]} {visibleYear}
            </Text>
            <TouchableOpacity
              onPress={() => setWorkInfoOpen(true)}
              hitSlop={10}
              style={styles.monthInfo}
              accessibilityRole="button"
              accessibilityLabel="Dni robocze, wymiar czasu pracy i święta w tym miesiącu"
            >
              <Feather name="info" size={17} color={colors.primary.gold} />
            </TouchableOpacity>
          </View>
        )}
        style={[styles.calendar, isWideLayout && styles.calendarWide]}
        />
      </View>

      <View style={[styles.eventsSection, isWideLayout && styles.eventsSectionWide]}>
        <Text style={styles.sectionTitle}>
          {selectedDate === toISODate(new Date())
            ? 'Dzisiaj'
            : new Date(selectedDate + 'T00:00:00').toLocaleDateString('pl-PL', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
          {eventsForSelectedDate.length > 0 && ` (${eventsForSelectedDate.length})`}
        </Text>

        <SpecialDayNotice from={selectedDate} style={{ marginHorizontal: spacing.md, marginBottom: spacing.sm }} />

        {canAddInquiry && <TouchableOpacity style={styles.addInquiryBtn} onPress={() => setInquiryModalVisible(true)}>
          <Feather name="phone-call" size={16} color={colors.primary.gold} />
          <Text style={styles.addInquiryBtnText}>Dodaj zapytanie</Text>
        </TouchableOpacity>}

        {eventsForSelectedDate.length === 0 ? (
          <View style={styles.emptyState}>
            <Feather name="calendar" size={32} color={colors.text.tertiary} />
            <Text style={styles.emptyText}>Brak eventów w tym dniu</Text>
          </View>
        ) : (
          <FlatList
            data={eventsForSelectedDate}
            keyExtractor={(item) => item.id}
            renderItem={renderEvent}
            refreshControl={
              <RefreshControl
                refreshing={isLoading}
                onRefresh={fetchEvents}
                tintColor={colors.primary.gold}
              />
            }
            contentContainerStyle={styles.eventsList}
          />
        )}
      </View>

      <WorkingTimeSheet
        visible={workInfoOpen}
        onClose={() => setWorkInfoOpen(false)}
        year={visibleYear}
        month={visibleMonthNumber}
        holidays={holidays}
      />

      <NewInquiryModal
        visible={canAddInquiry && inquiryModalVisible}
        onClose={() => setInquiryModalVisible(false)}
        initialDate={selectedDate}
        onSaved={fetchEvents}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  colleagueBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.background.tertiary,
  },
  colleagueBadgeText: { fontSize: 10, color: colors.text.tertiary, fontWeight: '600' },
  // Nazwa miesiąca jak w nagłówku kalendarza (16 pt, pogrubiona) i (i) — czas pracy i święta.
  monthHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 10 },
  monthTitle: { fontSize: 16, fontWeight: '700', color: colors.text.primary },
  monthInfo: { padding: 2 },
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  containerRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  calendarColumn: {
    flex: 1,
    maxWidth: 480,
    borderRightWidth: 1,
    borderRightColor: colors.border.default,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background.primary,
  },
  calendar: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },
  calendarWide: {
    borderBottomWidth: 0,
  },
  eventsSection: {
    flex: 1,
    paddingTop: spacing.md,
  },
  eventsSectionWide: {
    flex: 1.3,
  },
  sectionTitle: {
    fontFamily: 'MBFAtom',
    fontSize: 16,
    fontWeight: '400',
    color: colors.text.primary,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
  },
  eventsList: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.lg,
  },
  eventCard: {
    flexDirection: 'row',
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    marginBottom: spacing.sm,
    overflow: 'hidden',
  },
  eventIndicator: {
    width: 4,
  },
  eventContent: {
    flex: 1,
    padding: spacing.md,
  },
  eventTime: {
    fontSize: 12,
    color: colors.text.tertiary,
    marginBottom: 4,
  },
  eventTitle: {
    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: 15,
    fontWeight: '400',
    color: colors.text.primary,
    marginBottom: 4,
  },
  eventLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 6,
  },
  eventLocation: {
    fontSize: 12,
    color: colors.text.tertiary,
    flex: 1,
  },
  eventStatusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  addInquiryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary.gold + '15',
    borderWidth: 1,
    borderColor: colors.primary.gold + '40',
    borderRadius: 10,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  addInquiryBtnText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: '600',
    color: colors.primary.gold,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: spacing.xl,
  },
  emptyText: {
    marginTop: spacing.sm,
    fontSize: 14,
    color: colors.text.tertiary,
  },
});

export default function CalendarScreen({ initialMeetingId }: { initialMeetingId?: string | null }) {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(
    initialMeetingId ?? null,
  );
  const [selectedInquiryId, setSelectedInquiryId] = useState<string | null>(null);

  useEffect(() => {
    if (initialMeetingId) {
      setSelectedMeetingId(initialMeetingId);
    }
  }, [initialMeetingId]);

  const handleEventPress = (item: CalendarEvent) => {
    if (item.is_meeting || item.status === 'meeting') {
      setSelectedMeetingId(item.id);
      return;
    }

    if (item.id.startsWith('inquiry-')) {
      setSelectedInquiryId(item.id.replace('inquiry-', ''));
      return;
    }

    setSelectedEventId(item.id);
  };

  if (selectedInquiryId) {
    return (
      <PermissionGate module="inquiries">
        <TaskDetailScreen
          route={{ params: { taskId: selectedInquiryId } }}
          navigation={{ goBack: () => setSelectedInquiryId(null) }}
        />
      </PermissionGate>
    );
  }

  if (selectedMeetingId) {
    return (
      <MeetingsScreen
        initialMeetingId={selectedMeetingId}
        onBack={() => setSelectedMeetingId(null)}
      />
    );
  }

  if (selectedEventId) {
    return <EventDetailScreen eventId={selectedEventId} onBack={() => setSelectedEventId(null)} />;
  }

  return (
    <PermissionGate module="calendar">
      <CalendarContent onEventPress={handleEventPress} />
    </PermissionGate>
  );
}
