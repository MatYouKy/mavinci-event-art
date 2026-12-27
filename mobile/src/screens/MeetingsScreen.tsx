import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  TextInput,
  ScrollView,
  Alert,
  Platform,
  Switch,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
} from 'react-native';
import { MEETING_RECURRENCE_OPTIONS, meetingRecurrenceLabel } from '../lib/meetingRecurrence';
import {
  MEETING_RESPONSES,
  MEETING_STATUSES,
  meetingNeedsMyResponse,
  meetingResponseOption,
  meetingResponseSummaryText,
  meetingStatus,
  meetingStatusOption,
  myMeetingResponse,
  type MeetingResponse,
  type MeetingStatus,
} from '../lib/meetingStatus';
import { cancelObsoleteMeetingAlerts } from '../services/meetingReminders';
import SwipeableRow from '../components/SwipeableRow';
import { type TimelineDetails, type TimelineIcon } from '../components/Timeline/ScheduleTimeline';
import CalendarTimeline, { type CalendarEntry } from '../components/Timeline/CalendarTimeline';
import TeamAvailabilityTimeline from '../components/Timeline/TeamAvailabilityTimeline';
import MeetingConflictsNotice from '../components/Meetings/MeetingConflictsNotice';
import MeetingChatCard from '../components/Meetings/MeetingChatCard';
import VoiceCapture from '../components/Voice/VoiceCapture';
import { Segmented, afterModal } from '../components/Inquiries/InquiryKit';
import { HOUR, SCREEN_VIEWS, addDays, formatEntryTime, startOfDay, useScreenTimeline, type ScreenView } from '../lib/scheduleTimeline';
import { notifyMeetingContacts, type MeetingMailBefore } from '../lib/teamAvailabilityApi';
import { navigateToChat, navigateToEvent, navigateToWhiteboard } from '../navigation/navigationRef';

import * as Notifications from 'expo-notifications';
import { ANDROID_NOTIFICATION_CHANNEL } from '../services/pushNotifications';

import { Feather } from '@expo/vector-icons';
import { appPalette, colors, spacing, typography } from '../theme';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { SearchableDropdown } from '../components/SearchableDropdown';
import DateTimePicker from '@react-native-community/datetimepicker';

// --- Types ---
type MeetingPickerType = 'startDate' | 'startTime' | 'endDate' | 'endTime';
interface Employee {
  id: string;
  name: string;
  surname: string;
}

interface Location {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
}

interface Meeting {
  series_id: string | null;
  recurrence_days: number;
  server_reminders: boolean;
  id: string;
  title: string;
  location_text: string | null;
  datetime_start: string | null;
  datetime_end: string | null;
  notes: string | null;
  color: string;
  is_all_day: boolean;
  created_by: string | null;
  alert_1_minutes: number | null;
  alert_2_minutes: number | null;
  alert_critical_minutes: number | null;
  is_private?: boolean | null;
  status?: string | null;
  /** Pracownicy (`employee_id`) i osoby spoza firmy (`contact_id`) — zapis spotkania przekazuje obie listy, żeby nikogo nie usunąć. */
  participants?: {
    employee_id: string | null;
    contact_id?: string | null;
    response?: string | null;
    contact?: { full_name: string | null; first_name: string | null; last_name: string | null } | null;
  }[];
  /** Lokalizacja z bazy — jej nazwę widzą osoby spoza firmy w e-mailu (porównanie „zmiana miejsca”). */
  location?: { name: string | null } | null;
}

interface NewMeetingForm {
  recurrence_days: number;
  is_private: boolean;
  status: MeetingStatus;
  title: string;
  color: string;
  location_text: string;
  datetime_start: Date;
  datetime_end: Date;
  notes: string;
  alert_1_enabled: boolean;
  alert_1_minutes: number;
  alert_2_enabled: boolean;
  alert_2_minutes: number;
  alert_critical_enabled: boolean;
  alert_critical_minutes: number;
}

// --- Helpers ---

/** Uczestnik w zapisie spotkania (`save_meeting`): pracownik albo osoba spoza firmy. */
type ParticipantRef = { employee_id?: string; contact_id?: string };

/** Widoki ekranu: lista, kalendarz i „Pracownicy” (zajętość wybranych osób — docs/team-availability.md). */
type MeetingsView = ScreenView | 'people';
const MEETING_VIEWS: ReadonlyArray<{ id: MeetingsView; label: string }> = [...SCREEN_VIEWS, { id: 'people', label: 'Pracownicy' }];

/** Nazwa osoby spoza firmy (kontakt) w spotkaniu. */
function contactName(participant: NonNullable<Meeting['participants']>[number]): string {
  const contact = participant.contact;
  return contact?.full_name?.trim() || `${contact?.first_name ?? ''} ${contact?.last_name ?? ''}`.trim() || 'Osoba spoza firmy';
}

/** Stan spotkania sprzed zmiany — serwer wybiera wiadomość dla osób spoza firmy (zmiana, odwołanie, „nieaktualne”). */
function mailBefore(meeting: Meeting): MeetingMailBefore {
  return {
    start: meeting.datetime_start || '',
    end: meeting.datetime_end,
    allDay: meeting.is_all_day === true,
    location: meeting.location?.name || meeting.location_text || '',
    status: meetingStatus(meeting.status),
    contactIds: (meeting.participants || []).map((p) => p.contact_id).filter((id): id is string => Boolean(id)),
  };
}

const DEFAULT_MEETING_COLOR = '#d3bb73';

const MEETING_COLORS = [
  { value: '#d3bb73', label: 'Złoty' },
  { value: '#3b82f6', label: 'Niebieski' },
  { value: '#22c55e', label: 'Zielony' },
  { value: '#a855f7', label: 'Fioletowy' },
  { value: '#ec4899', label: 'Różowy' },
  { value: '#f97316', label: 'Pomarańczowy' },
  { value: '#ef4444', label: 'Czerwony' },
  { value: '#64748b', label: 'Szary' },
];

const ALERT_OPTIONS = [
  { value: 0, label: 'W momencie rozpoczęcia' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 60, label: '1 godz.' },
  { value: 120, label: '2 godz.' },
  { value: 360, label: '6 godz.' },
  { value: 720, label: '12 godz.' },
  { value: 1440, label: '1 dzień' },
  { value: 2880, label: '2 dni' },
  { value: 4320, label: '3 dni' },
  { value: 10080, label: '7 dni' },
];

function minutesToLabel(minutes: number): string {
  if (minutes === 0) return 'w momencie rozpoczęcia';
  if (minutes >= 1440) {
    const days = Math.round(minutes / 1440);
    return days === 1 ? '1 dzień' : `${days} dni`;
  }
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (mins === 0) return hours === 1 ? '1 godz.' : `${hours} godz.`;
    return `${hours} godz. ${mins} min`;
  }
  return `${minutes} min`;
}

// Notification handler is set globally in App.tsx - do not duplicate here

async function scheduleMeetingAlerts(meeting: Meeting) {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();

  for (const notification of scheduled) {
    if (notification.content.data?.meetingId === meeting.id) {
      await Notifications.cancelScheduledNotificationAsync(notification.identifier);
    }
  }

  if (meeting.server_reminders) return;

  const meetingTime = new Date(meeting.datetime_start || '').getTime();
  const now = Date.now();

  const alerts = [
    {
      minutes: meeting.alert_1_minutes,
      label: 'Przypomnienie',
      priority: Notifications.AndroidNotificationPriority.DEFAULT,
    },
    {
      minutes: meeting.alert_2_minutes,
      label: 'Przypomnienie',
      priority: Notifications.AndroidNotificationPriority.HIGH,
    },
    {
      minutes: meeting.alert_critical_minutes,
      label: 'PILNE',
      priority: Notifications.AndroidNotificationPriority.MAX,
    },
  ];

  for (const alert of alerts) {
    if (alert.minutes == null || alert.minutes < 0) continue;

    const triggerTime = meetingTime - alert.minutes * 60 * 1000;

    if (triggerTime <= now) continue;

    const secondsUntilTrigger = Math.max(1, Math.floor((triggerTime - now) / 1000));

    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${alert.label}: ${meeting.title}`,
        body: alert.minutes === 0 ? 'Spotkanie właśnie się rozpoczyna' : `Spotkanie za ${minutesToLabel(alert.minutes)}`,
        sound: true,
        priority: alert.priority,
        data: {
          type: 'meeting_reminder',
          meetingId: meeting.id,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: secondsUntilTrigger,
        repeats: false,
        // Android — kanał z dźwiękiem i banerem (jak powiadomienia push).
        channelId: ANDROID_NOTIFICATION_CHANNEL,
      },
    });
  }
}

async function requestNotificationPermissions() {
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

// --- Main Screen ---

interface MeetingsScreenProps {
  initialMeetingId?: string | null;
  /** `requestId` — kolejne wskazanie tego samego spotkania (powiadomienie, plan dnia) otwiera szczegóły ponownie. */
  route?: { params?: { meetingId?: string; requestId?: number; create?: number } };
  onBack?: () => void;
}

export default function MeetingsScreen({ initialMeetingId: initialId, route, onBack }: MeetingsScreenProps) {
  const initialMeetingId = initialId || route?.params?.meetingId;
  const meetingRequestId = route?.params?.requestId;
  /** Szybkie akcje w nagłówku („Spotkanie”) — formularz nowego spotkania. */
  const createRequest = route?.params?.create;
  const { employee } = useAuth();
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isSavingMeeting, setIsSavingMeeting] = useState(false);
  const [showNewMeeting, setShowNewMeeting] = useState(false);
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [editingMeeting, setEditingMeeting] = useState<Meeting | null>(null);
  const [editScope, setEditScope] = useState<'single' | 'future'>('single');
  // „Pracownicy”: widok zajętości i odświeżenie po zmianach spotkań; e-mail do osób spoza firmy po edycji.
  const [peopleView, setPeopleView] = useState(false);
  const [availabilityRefresh, setAvailabilityRefresh] = useState(0);
  const [mailContacts, setMailContacts] = useState(true);

  const createInitialForm = (): NewMeetingForm => {
    const start = new Date();

    start.setSeconds(0, 0);

    const roundedMinutes = Math.ceil(start.getMinutes() / 5) * 5;

    if (roundedMinutes >= 60) {
      start.setHours(start.getHours() + 1, 0, 0, 0);
    } else {
      start.setMinutes(roundedMinutes, 0, 0);
    }

    return {
      recurrence_days: 0,
      is_private: false,
      status: 'confirmed',
      title: '',
      color: DEFAULT_MEETING_COLOR,
      location_text: '',
      datetime_start: start,
      datetime_end: new Date(start.getTime() + 60 * 60 * 1000),
      notes: '',
      alert_1_enabled: true,
      alert_1_minutes: 1440,
      alert_2_enabled: true,
      alert_2_minutes: 120,
      alert_critical_enabled: true,
      alert_critical_minutes: 15,
    };
  };

  const [locations, setLocations] = useState<Location[]>([]);
  const [locationSearch, setLocationSearch] = useState('');
  const [selectedLocation, setSelectedLocation] = useState<Location | null>(null);

  const [form, setForm] = useState<NewMeetingForm>(createInitialForm);
  const [selectedParticipants, setSelectedParticipants] = useState<Employee[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [participantSearch, setParticipantSearch] = useState('');
  const [openedDropdown, setOpenedDropdown] = useState<string | null>(null);

  const [activeMeetingPicker, setActiveMeetingPicker] = useState<MeetingPickerType | null>(null);

  const meetingFormScrollRef = useRef<ScrollView>(null);
  /** Lista spotkań wczytana choć raz bez błędu (dopiero wtedy brak wskazanego spotkania znaczy, że go nie ma). */
  const meetingsLoadedRef = useRef(false);
  const savingMeetingRef = useRef(false);

  const handleFormInputFocus = () => {
    setActiveMeetingPicker(null);
  };

  const openMeetingPicker = (picker: MeetingPickerType) => {
    Keyboard.dismiss();
    setOpenedDropdown(null);
    setActiveMeetingPicker(picker);

    requestAnimationFrame(() => {
      meetingFormScrollRef.current?.scrollTo({ y: 110, animated: true });
    });
  };

  useEffect(() => {
    requestNotificationPermissions();
  }, []);

  useEffect(() => {
    const fetchFormData = async () => {
      const [employeesRes, locationsRes] = await Promise.all([
        supabase
          .from('employees')
          .select('id, name, surname')
          .eq('is_active', true)
          .order('surname'),

        supabase.from('locations').select('id, name, address, city').order('name'),
      ]);

      if (employeesRes.error) {
        console.error('Błąd pobierania pracowników:', employeesRes.error);
      } else {
        setEmployees((employeesRes.data as Employee[]) || []);
      }

      if (locationsRes.error) {
        console.error('Błąd pobierania lokalizacji:', locationsRes.error);
      } else {
        setLocations((locationsRes.data as Location[]) || []);
      }
    };

    fetchFormData();
  }, []);

  const fetchMeetings = useCallback(
    async (isRefresh = false) => {
      if (!employee) return;
      if (isRefresh) setRefreshing(true);
      else setIsLoading(true);

      try {
        const { data, error } = await supabase
          .from('meetings')
          .select(
            `
          *,
          location:locations(name),
          meeting_participants(employee_id, contact_id, response, contact:contacts(full_name, first_name, last_name))
        `,
          )
          .is('deleted_at', null)
          .order('datetime_start', { ascending: true });
        if (error) {
          console.error('Błąd pobierania spotkań:', error);
          return;
        }

        if (data) {
          const normalizedMeetings: Meeting[] = data.map((meeting: any) => ({
            ...meeting,
            participants: meeting.meeting_participants || [],
          }));

          const myMeetings = normalizedMeetings.filter(
            (meeting) =>
              meeting.created_by === employee.id ||
              meeting.participants?.some((participant) => participant.employee_id === employee.id),
          );

          setMeetings(myMeetings);
          meetingsLoadedRef.current = true;
          setAvailabilityRefresh((value) => value + 1);

          await cancelObsoleteMeetingAlerts().catch((error) => console.warn('[Meetings] Alert cleanup:', error));
          for (const meeting of myMeetings) {
            if (!meeting.server_reminders && meeting.datetime_start && new Date(meeting.datetime_start).getTime() > Date.now()) {
              await scheduleMeetingAlerts(meeting);
            }
          }
        }
      } catch (err) {
        // silently fail
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [employee],
  );

  useEffect(() => {
    fetchMeetings();
  }, [fetchMeetings]);

  // Spotkanie wskazane z powiadomienia (telefon, tablet), planu dnia albo widżetu: szczegóły otwierają się raz na każde
  // wskazanie — odświeżenie listy po zamknięciu ich nie otwiera ponownie. Spotkania nie ma na liście (np. zaproszenie sprzed
  // chwili przy otwartym ekranie) — najpierw odświeżenie listy, dopiero potem komunikat.
  const openedMeetingRef = useRef<string | null>(null);
  const refreshedMeetingRef = useRef<string | null>(null);
  const [meetingLookup, setMeetingLookup] = useState<string | null>(null);
  useEffect(() => {
    if (!initialMeetingId || isLoading || !meetingsLoadedRef.current) return;
    const key = `${initialMeetingId}:${meetingRequestId ?? ''}`;
    if (openedMeetingRef.current === key) return;

    const meeting = meetings.find((item) => item.id === initialMeetingId);

    if (meeting) {
      openedMeetingRef.current = key;
      setSelectedMeeting(meeting);
      return;
    }
    if (refreshedMeetingRef.current !== key) {
      refreshedMeetingRef.current = key;
      void fetchMeetings(true).finally(() => setMeetingLookup(key));
      return;
    }
    if (meetingLookup !== key) return;
    openedMeetingRef.current = key;
    Alert.alert('Spotkanie niedostępne', 'Nie znaleziono tego spotkania — mogło zostać usunięte albo nie jesteś już jego uczestnikiem.');
    onBack?.();
  }, [initialMeetingId, meetingRequestId, isLoading, meetings, meetingLookup, fetchMeetings, onBack]);

  const resetForm = () => {
    setForm(createInitialForm());
    setSelectedParticipants([]);
    setParticipantSearch('');
    setOpenedDropdown(null);
    setActiveMeetingPicker(null);
    setSelectedLocation(null);
    setLocationSearch('');
  };
  const handledCreate = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!createRequest || handledCreate.current === createRequest) return;
    handledCreate.current = createRequest;
    setEditingMeeting(null);
    setSelectedMeeting(null);
    resetForm();
    setShowNewMeeting(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createRequest]);

  const openEditMeeting = (meeting: Meeting) => {
    const start = meeting.datetime_start ? new Date(meeting.datetime_start) : new Date();

    const matchedLocation =
      locations.find((location) => {
        const label = [location.name, location.city].filter(Boolean).join(', ');
        return label === meeting.location_text || location.name === meeting.location_text;
      }) ?? null;

    setSelectedLocation(matchedLocation);
    setLocationSearch(matchedLocation ? '' : meeting.location_text || '');

    const end = meeting.datetime_end
      ? new Date(meeting.datetime_end)
      : new Date(start.getTime() + 60 * 60 * 1000);

    setForm({
      recurrence_days: meeting.recurrence_days ?? 0,
      is_private: !!meeting.is_private,
      status: meetingStatus(meeting.status),
      title: meeting.title || '',
      color: meeting.color || DEFAULT_MEETING_COLOR,
      location_text: matchedLocation?.name || meeting.location_text || '',
      datetime_start: start,
      datetime_end: end,
      notes: meeting.notes || '',
      alert_1_enabled: meeting.alert_1_minutes !== null,
      alert_1_minutes: meeting.alert_1_minutes ?? 1440,
      alert_2_enabled: meeting.alert_2_minutes !== null,
      alert_2_minutes: meeting.alert_2_minutes ?? 120,
      alert_critical_enabled: meeting.alert_critical_minutes !== null,
      alert_critical_minutes: meeting.alert_critical_minutes ?? 15,
    });

    setEditScope('single');
    setMailContacts(true);
    setEditingMeeting(meeting);
    setSelectedMeeting(null);
    setShowNewMeeting(true);
    setActiveMeetingPicker(null);

    // Load participants for this meeting
    const participantIds = (meeting.participants || []).map((p) => p.employee_id).filter((id): id is string => Boolean(id));
    const matched = employees.filter((e) => participantIds.includes(e.id));
    setSelectedParticipants(matched);
    setParticipantSearch('');
    setOpenedDropdown(null);
  };

  const handleSaveMeeting = async () => {
    if (savingMeetingRef.current) return;

    if (!employee || !form.title.trim()) {
      Alert.alert('Błąd', 'Podaj tytuł spotkania');
      return;
    }

    if (!form.datetime_start) {
      Alert.alert('Błąd', 'Podaj datę i godzinę rozpoczęcia');
      return;
    }

    if (!form.datetime_end) {
      Alert.alert('Błąd', 'Podaj datę i godzinę zakończenia');
      return;
    }

    if (form.datetime_end.getTime() <= form.datetime_start.getTime()) {
      Alert.alert(
        'Nieprawidłowy termin',
        'Godzina zakończenia musi być późniejsza niż rozpoczęcie.',
      );
      return;
    }

    savingMeetingRef.current = true;
    setIsSavingMeeting(true);
    // E-mail do osób spoza firmy po zapisie zmian (kontakty dodaje się w CRM i na Macu; telefon je zachowuje).
    const mail = editingMeeting ? mailBefore(editingMeeting) : null;
    const mailMeetingId = editingMeeting?.id ?? null;
    const mailScope: 'single' | 'future' = editingMeeting?.series_id ? editScope : 'single';
    const notify = Boolean(mailContacts && mail && mail.contactIds.length > 0);

    const payload = {
      title: form.title.trim(),
      color: form.color,
      location_text: form.location_text.trim() || null,
      datetime_start: form.datetime_start.toISOString(),
      datetime_end: form.datetime_end.toISOString(),
      notes: form.notes.trim() || null,
      alert_1_minutes: form.alert_1_enabled ? form.alert_1_minutes : null,
      alert_2_minutes: form.alert_2_enabled ? form.alert_2_minutes : null,
      alert_critical_minutes: form.alert_critical_enabled ? form.alert_critical_minutes : null,
      is_private: form.is_private,
      status: form.status,
    };

    try {
      const participantIds = [...new Set([...selectedParticipants.map((p) => p.id), employee.id])];
      // Osoby spoza firmy (dodane w CRM albo na Macu) zostają — formularz w aplikacji wybiera tylko pracowników.
      const contactIds = [...new Set((editingMeeting?.participants || []).map((p) => p.contact_id).filter((id): id is string => Boolean(id)))];
      const { error } = await supabase.rpc('save_meeting', {
        p_id: editingMeeting?.id || null,
        p_data: payload,
        p_participants: [
          ...participantIds.map((employee_id): ParticipantRef => ({ employee_id })),
          ...contactIds.map((contact_id): ParticipantRef => ({ contact_id })),
        ],
        p_recurrence_days: form.recurrence_days,
        p_scope: editingMeeting?.series_id ? editScope : 'single',
      });
      if (error) throw error;
      // Persistence succeeded; local cleanup must not turn it into a failed save.
      void cancelObsoleteMeetingAlerts().catch((error) => console.warn('[Meetings] Alert cleanup:', error));

      setShowNewMeeting(false);
      setEditingMeeting(null);
      resetForm();
      await fetchMeetings();
      if (notify && mailMeetingId) void sendContactMail(mailMeetingId, mail, mailScope);
    } catch (err: any) {
      Alert.alert(
        'Błąd',
        err.message ||
          (editingMeeting ? 'Nie udało się zapisać zmian' : 'Nie udało się utworzyć spotkania'),
      );
    } finally {
      savingMeetingRef.current = false;
      setIsSavingMeeting(false);
    }
  };

  /** Wiadomość do osób spoza firmy (serwer CRM — zaproszenie, zmiana, odwołanie z plikiem .ics); wynik w komunikacie. */
  const sendContactMail = async (meetingId: string, before: MeetingMailBefore | null, scope: 'single' | 'future') => {
    try {
      const result = await notifyMeetingContacts(meetingId, before, scope);
      if (result.message) setToast(result.message);
    } catch (error) {
      Alert.alert('E-mail do osób spoza firmy', error instanceof Error ? error.message : 'Nie udało się wysłać wiadomości.');
    }
  };

  /** Po przeniesieniu terminu albo usunięciu: pytanie o e-mail do osób spoza firmy (jak w CRM i na Macu). */
  const askContactMail = (meeting: Meeting, before: MeetingMailBefore, question: string, scope: 'single' | 'future' = 'single') => {
    const names = (meeting.participants || []).filter((p) => p.contact_id).map(contactName);
    if (!names.length) return;
    afterModal(() => {
      Alert.alert('E-mail do osób spoza firmy', `${question}\n${names.join(', ')}`, [
        { text: 'Nie wysyłaj', style: 'cancel' },
        { text: 'Wyślij e-mail', onPress: () => { void sendContactMail(meeting.id, before, scope); } },
      ]);
    });
  };

  // Czat spotkania: najpierw zamknięcie szczegółów (iOS nie pokaże rozmowy pod otwartym oknem), potem rozmowa w Komunikatorze.
  const openMeetingChat = (conversationId: string) => {
    setSelectedMeeting(null);
    if (initialMeetingId) onBack?.();
    setTimeout(() => navigateToChat(conversationId), Platform.OS === 'ios' ? 400 : 0);
  };

  const handleDeleteMeeting = async (meetingId: string) => {
    const meeting = meetings.find((item) => item.id === meetingId);
    const remove = async (scope: 'single' | 'future') => {
      const before = meeting ? mailBefore(meeting) : null;
      try {
        const { error } = await supabase.rpc('delete_meeting_occurrences', { p_id: meetingId, p_scope: scope });
        if (error) throw error;
        setSelectedMeeting(null);
        await fetchMeetings();
        if (meeting && before) askContactMail(meeting, before, 'Wysłać osobom spoza firmy e-mail o odwołaniu spotkania?', scope);
      } catch (error: any) {
        Alert.alert('Błąd', error.message || 'Nie udało się usunąć spotkania');
      }
    };
    Alert.alert('Usunąć spotkanie?', meeting?.series_id
      ? 'Wybierz tylko ten termin albo ten i kolejne niezakończone terminy cyklu.'
      : 'Tej operacji nie można cofnąć.', [
      { text: 'Anuluj', style: 'cancel' },
      { text: meeting?.series_id ? 'Tylko ten termin' : 'Usuń', style: 'destructive', onPress: () => { void remove('single'); } },
      ...(meeting?.series_id ? [{ text: 'To i kolejne', style: 'destructive' as const, onPress: () => { void remove('future'); } }] : []),
    ]);
  };

  const [respondingTo, setRespondingTo] = useState<MeetingResponse | null>(null);
  // Spotkanie, przy którym rozwinięto „Zmień odpowiedź” — po odpowiedzi przyciski się chowają.
  const [changingResponseId, setChangingResponseId] = useState<string | null>(null);
  const respondToMeeting = async (meeting: Meeting, response: MeetingResponse) => {
    if (!employee || respondingTo) return;
    setRespondingTo(response);
    try {
      const { error } = await supabase.rpc('respond_to_meeting', { p_meeting_id: meeting.id, p_response: response });
      if (error) throw error;
      const update = (m: Meeting): Meeting =>
        m.id === meeting.id
          ? { ...m, participants: (m.participants || []).map((p) => (p.employee_id === employee.id ? { ...p, response } : p)) }
          : m;
      setMeetings((current) => current.map(update));
      setSelectedMeeting((current) => (current ? update(current) : current));
      setChangingResponseId(null);
    } catch (error: any) {
      Alert.alert('Błąd', error?.message || 'Nie udało się zapisać odpowiedzi');
    } finally {
      setRespondingTo(null);
    }
  };

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' });
  };

  const formatTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  };

  const isUpcoming = (dateStr: string) => new Date(dateStr).getTime() > Date.now();

  // Lista albo oś czasu (dzień / tydzień / miesiąc) — te same spotkania (moje i z moim udziałem); wybór zapamiętany na urządzeniu.
  const timeline = useScreenTimeline('meetings', 'week');
  const timelineEntries = useMemo<(CalendarEntry & { meeting: Meeting })[]>(() => meetings.flatMap((meeting) => {
    const begin = Date.parse(meeting.datetime_start || '');
    if (!Number.isFinite(begin)) return [];
    const finish = Date.parse(meeting.datetime_end || '');
    const allDay = meeting.is_all_day === true;
    const start = allDay ? startOfDay(begin).getTime() : begin;
    const end = allDay
      ? addDays(startOfDay(Number.isFinite(finish) && finish > begin ? finish - 1 : begin), 1).getTime()
      : Number.isFinite(finish) && finish > begin ? finish : begin + HOUR;
    const dimmed = meetingStatusOption(meeting.status).value === 'cancelled' || myMeetingResponse(meeting, employee?.id) === 'declined';
    return [{
      id: meeting.id,
      start,
      end,
      allDay,
      title: meeting.title || 'Spotkanie',
      subtitle: meeting.location_text,
      color: meeting.color || DEFAULT_MEETING_COLOR,
      dimmed,
      locked: meeting.is_private === true,
      pending: meetingNeedsMyResponse(meeting, employee?.id) && meeting.created_by !== employee?.id,
      repeat: Boolean(meeting.series_id),
      meeting,
    }];
  }), [meetings, employee?.id]);

  /** Spotkania w trakcie zmiany terminu (przeciągnięcie w kalendarzu). */
  const [movingIds, setMovingIds] = useState<ReadonlySet<string>>(() => new Set());
  /** Komunikat po czynności (na dole ekranu, kilka sekund). */
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  /** Nowy termin z kalendarza (jak w CRM): tylko ten termin cyklu, uczestnicy — pracownicy i osoby spoza firmy — bez zmian. */
  const moveMeeting = async (meeting: Meeting, start: Date, end: Date) => {
    const before = { datetime_start: meeting.datetime_start, datetime_end: meeting.datetime_end };
    const mail = mailBefore(meeting);
    const others = (meeting.participants || []).some((p) => p.employee_id && p.employee_id !== meeting.created_by);
    setMeetings((current) => current.map((m) => (m.id === meeting.id ? { ...m, datetime_start: start.toISOString(), datetime_end: end.toISOString() } : m)));
    setMovingIds((current) => new Set(current).add(meeting.id));
    try {
      const { error } = await supabase.rpc('save_meeting', {
        p_id: meeting.id,
        p_data: { datetime_start: start.toISOString(), datetime_end: end.toISOString() },
        p_participants: (meeting.participants || []).flatMap((p): ParticipantRef[] => (
          p.employee_id ? [{ employee_id: p.employee_id }] : p.contact_id ? [{ contact_id: p.contact_id }] : [])),
        p_recurrence_days: meeting.series_id ? meeting.recurrence_days ?? 0 : 0,
        p_scope: 'single',
      });
      if (error) throw error;
      void cancelObsoleteMeetingAlerts().catch((cause: unknown) => console.warn('[Meetings] Alert cleanup:', cause));
      setToast(`Nowy termin: ${formatEntryTime({ start: start.getTime(), end: end.getTime() })}`
        + (meeting.series_id ? ' (tylko ten termin cyklu)' : '') + (others ? '. Uczestnicy dostaną powiadomienie i potwierdzą go ponownie.' : '.'));
      await fetchMeetings(true);
      askContactMail(meeting, mail, 'Wysłać osobom spoza firmy e-mail o nowym terminie?');
    } catch (err: any) {
      setMeetings((current) => current.map((m) => (m.id === meeting.id ? { ...m, ...before } : m)));
      Alert.alert('Błąd', err?.message || 'Nie udało się zmienić terminu spotkania');
    } finally {
      setMovingIds((current) => {
        const next = new Set(current);
        next.delete(meeting.id);
        return next;
      });
    }
  };

  /** Nowe spotkanie z kalendarza na wybraną godzinę. */
  const createMeetingAt = (start: Date, end: Date) => {
    setEditingMeeting(null);
    resetForm();
    setForm((current) => ({ ...current, datetime_start: start, datetime_end: end }));
    setShowNewMeeting(true);
  };

  /** Widok „Pracownicy”: przytrzymanie wolnej godziny w kolumnie osoby — nowe spotkanie z tą osobą. */
  const createMeetingWith = (start: Date, end: Date, employeeIds: string[]) => {
    createMeetingAt(start, end);
    setSelectedParticipants(employees.filter((item) => employeeIds.includes(item.id)));
  };

  /** Szczegóły spotkania pod osią: status, miejsce, uczestnicy, notatki; odpowiedź, szczegóły, edycja, nawigacja. */
  const meetingDetails = (meeting: Meeting): TimelineDetails => {
    const status = meetingStatusOption(meeting.status);
    const mine = myMeetingResponse(meeting, employee?.id);
    const organizer = Boolean(employee?.id && meeting.created_by === employee.id);
    const needsAnswer = !organizer && meetingNeedsMyResponse(meeting, employee?.id) && isUpcoming(meeting.datetime_end || meeting.datetime_start || '');
    const answer = mine && mine !== 'pending' && !organizer ? meetingResponseOption(mine) : null;
    const place = meeting.location_text?.trim() || '';
    return {
      badge: status.value !== 'confirmed'
        ? { label: status.label, color: status.color }
        : needsAnswer ? { label: 'Czeka na Twoją odpowiedź', color: colors.primary.gold }
          : answer ? { label: `Twoja odpowiedź: ${answer.label}`, color: answer.color } : null,
      facts: [
        place ? { icon: 'map-pin', text: place } : null,
        meeting.participants?.length ? { icon: 'users', text: `Uczestnicy${meetingResponseSummaryText(meeting) ? ` · ${meetingResponseSummaryText(meeting)}` : ''}` } : null,
        meeting.series_id ? { icon: 'repeat', text: `${meetingRecurrenceLabel(meeting.recurrence_days, meeting.datetime_start)} (czas polski)` } : null,
        { icon: meeting.is_private ? 'lock' : 'briefcase', text: meeting.is_private ? 'Spotkanie prywatne' : 'Spotkanie firmowe' },
      ],
      description: meeting.notes?.trim() || null,
      actions: [
        ...(needsAnswer
          ? MEETING_RESPONSES.filter((option) => option.value !== 'pending').map((option) => ({
            label: option.action,
            icon: (option.value === 'accepted' ? 'check' : option.value === 'declined' ? 'x' : 'help-circle') as TimelineIcon,
            primary: option.value === 'accepted',
            danger: option.value === 'declined',
            disabled: Boolean(respondingTo),
            onPress: () => { void respondToMeeting(meeting, option.value); },
          }))
          : []),
        { label: 'Szczegóły', icon: 'maximize-2', primary: !needsAnswer, onPress: () => setSelectedMeeting(meeting) },
        organizer ? { label: 'Edytuj', icon: 'edit-2', onPress: () => openEditMeeting(meeting) } : null,
        place ? {
          label: 'Nawiguj',
          icon: 'navigation',
          onPress: () => {
            const query = encodeURIComponent(place);
            void Linking.openURL(Platform.OS === 'ios' ? `https://maps.apple.com/?q=${query}` : `https://www.google.com/maps/search/?api=1&query=${query}`);
          },
        } : null,
      ],
    };
  };

  const upcomingMeetings = meetings.filter((m) => isUpcoming(m.datetime_start || ''));
  const pastMeetings = meetings.filter((m) => !isUpcoming(m.datetime_start || ''));
  const availableMeetingColors = MEETING_COLORS.some(
    (option) => option.value.toLowerCase() === form.color.toLowerCase(),
  )
    ? MEETING_COLORS
    : [{ value: form.color, label: 'Obecny' }, ...MEETING_COLORS];

const renderMeetingCard = ({ item }: { item: Meeting }) => {
  const upcoming = isUpcoming(item.datetime_start || '');
  const hasAlerts = [item.alert_1_minutes, item.alert_2_minutes, item.alert_critical_minutes].some((minutes) => minutes != null);
  const status = meetingStatusOption(item.status);
  const mine = myMeetingResponse(item, employee?.id);
  const dimmed = status.value === 'cancelled' || mine === 'declined';

  return (
    <SwipeableRow onDelete={() => handleDeleteMeeting(item.id)}>
      <TouchableOpacity
        style={[styles.meetingCard, (!upcoming || dimmed) && styles.meetingCardPast]}
        activeOpacity={0.7}
        onPress={() => setSelectedMeeting(item)}
      >
        <View
          style={[
            styles.meetingStripe,
            { backgroundColor: item.color || colors.primary.gold },
          ]}
        />

        <View style={styles.meetingContent}>
          <View style={styles.meetingHeader}>
            {!!item.is_private && <Feather name="lock" size={13} color={colors.text.tertiary} accessibilityLabel="Spotkanie prywatne" />}
            <Text
              style={[styles.meetingTitle, !upcoming && styles.textPast, dimmed && styles.textCancelled]}
              numberOfLines={1}
            >
              {item.title}
            </Text>
            {meetingNeedsMyResponse(item, employee?.id) && upcoming && (
              <View style={[styles.statusBadge, { backgroundColor: `${colors.primary.gold}26` }]}>
                <Text style={[styles.statusBadgeText, { color: colors.primary.gold }]}>Odpowiedz</Text>
              </View>
            )}
            {status.value !== 'confirmed' && (
              <View style={[styles.statusBadge, { backgroundColor: `${status.color}26` }]}>
                <Text style={[styles.statusBadgeText, { color: status.color }]}>{status.label}</Text>
              </View>
            )}

            {!!item.series_id && <Feather name="repeat" size={14} color={colors.primary.gold} accessibilityLabel="Spotkanie cykliczne" />}
            {hasAlerts && upcoming && (
              <Feather
                name="bell"
                size={14}
                color={colors.primary.gold}
              />
            )}
          </View>

          <View style={styles.meetingMeta}>
            <Feather
              name="clock"
              size={12}
              color={colors.text.tertiary}
            />

            <Text style={styles.meetingMetaText}>
              {formatDate(item.datetime_start || '')} •{' '}
              {formatTime(item.datetime_start || '')}
              {item.datetime_end &&
                ` – ${formatTime(item.datetime_end || '')}`}
            </Text>
          </View>

          {item.location_text && (
            <View style={styles.meetingMeta}>
              <Feather
                name="map-pin"
                size={12}
                color={colors.text.tertiary}
              />

              <Text
                style={styles.meetingMetaText}
                numberOfLines={1}
              >
                {item.location_text}
              </Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    </SwipeableRow>
  );
};

  const AlertTimePicker = ({
    label,
    enabled,
    onToggle,
    value,
    onValueChange,
    isCritical,
  }: {
    label: string;
    enabled: boolean;
    onToggle: (value: boolean) => void;
    value: number;
    onValueChange: (value: number) => void;
    isCritical?: boolean;
  }) => {
    const availableAlertOptions = ALERT_OPTIONS.some((option) => option.value === value)
      ? ALERT_OPTIONS
      : [{ value, label: minutesToLabel(value) }, ...ALERT_OPTIONS].sort(
          (first, second) => first.value - second.value,
        );

    return (
      <View
        style={[
          styles.alertPickerBlock,
          isCritical && styles.alertPickerBlockCritical,
          enabled && styles.alertPickerBlockEnabled,
        ]}
      >
        <View style={styles.alertSliderHeader}>
          <View style={styles.alertSliderLabelRow}>
            <Feather
              name={isCritical ? 'alert-triangle' : 'bell'}
              size={14}
              color={isCritical ? colors.status.error : colors.text.secondary}
            />

            <Text
              style={[
                styles.alertSliderLabel,
                isCritical && {
                  color: colors.status.error,
                },
              ]}
            >
              {label}
            </Text>
            {enabled && (
              <Text style={[styles.alertCurrentValue, isCritical && styles.alertCriticalText]}>
                {minutesToLabel(value)}{value > 0 ? ' przed' : ''}
              </Text>
            )}
          </View>

          <Switch
            style={styles.alertSwitch}
            value={enabled}
            onValueChange={onToggle}
            trackColor={{
              false: colors.background.primary,
              true: isCritical ? `${colors.status.error}55` : `${colors.primary.gold}55`,
            }}
            thumbColor={
              enabled
                ? isCritical
                  ? colors.status.error
                  : colors.primary.gold
                : colors.text.tertiary
            }
          />
        </View>

        {enabled && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.alertOptions}
          >
            {availableAlertOptions.map((option) => {
              const selected = option.value === value;

              return (
                <TouchableOpacity
                  key={option.value}
                  style={[
                    styles.alertOption,
                    selected && styles.alertOptionSelected,
                    selected && isCritical && styles.alertOptionCriticalSelected,
                  ]}
                  onPress={() => onValueChange(option.value)}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${label}: ${option.label}${option.value > 0 ? ' przed spotkaniem' : ''}`}
                >
                  <Text
                    style={[
                      styles.alertOptionText,
                      selected && styles.alertOptionTextSelected,
                    ]}
                  >
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </View>
    );
  };

  if (isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary.gold} size="large" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Spotkania</Text>
        <View style={styles.headerActions}>
          {/* Szybki wpis głosem (u354) — po zapisie spotkania lista odświeża się od razu. */}
          <VoiceCapture variant="icon" onSaved={(reply) => { if (reply.kind === 'meeting') void fetchMeetings(true); }} />
          <TouchableOpacity
            style={styles.addButton}
            onPress={() => {
              setEditingMeeting(null);
              resetForm();
              setShowNewMeeting(true);
            }}
          >
            <Feather name="plus" size={20} color={colors.background.primary} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.viewSwitch}>
        <Segmented<MeetingsView>
          value={peopleView ? 'people' : timeline.view}
          options={MEETING_VIEWS}
          onChange={(value) => {
            if (value === 'people') {
              setPeopleView(true);
            } else {
              setPeopleView(false);
              timeline.setView(value);
            }
          }}
        />
      </View>

      {peopleView ? (
        <TeamAvailabilityTimeline
          day={timeline.anchor}
          onDayChange={timeline.setAnchor}
          refreshKey={availabilityRefresh}
          onOpenMeeting={(id) => {
            const meeting = meetings.find((item) => item.id === id);
            if (meeting) setSelectedMeeting(meeting);
            else Alert.alert('Spotkanie', 'Tego spotkania nie ma na Twojej liście spotkań.');
          }}
          onOpenEvent={(id) => navigateToEvent(id)}
          onCreate={createMeetingWith}
        />
      ) : timeline.view === 'timeline' ? (
        <CalendarTimeline
          zoom={timeline.zoom}
          onZoomChange={timeline.setZoom}
          anchor={timeline.anchor}
          onAnchorChange={timeline.setAnchor}
          scale={timeline.scale}
          onScaleChange={timeline.setScale}
          entries={timelineEntries}
          details={(entry) => meetingDetails(entry.meeting)}
          refreshing={refreshing}
          onRefresh={() => fetchMeetings(true)}
          emptyText="Brak spotkań w tym okresie."
          canMove={(entry) => Boolean(employee?.id && entry.meeting.created_by === employee.id) && !entry.allDay}
          onMove={(entry, start, end) => { void moveMeeting(entry.meeting, start, end); }}
          onCreate={createMeetingAt}
          savingIds={movingIds}
        />
      ) : (
      <FlatList
        data={[...upcomingMeetings, ...pastMeetings]}
        keyExtractor={(item) => item.id}
        renderItem={renderMeetingCard}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchMeetings(true)}
            tintColor={colors.primary.gold}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="calendar" size={48} color={colors.text.tertiary} />
            <Text style={styles.emptyText}>Brak spotkań</Text>
            <Text style={styles.emptySubtext}>Dodaj nowe spotkanie przyciskiem +</Text>
          </View>
        }
        ListHeaderComponent={
          upcomingMeetings.length > 0 ? (
            <Text style={styles.sectionTitle}>Nadchodzące ({upcomingMeetings.length})</Text>
          ) : null
        }
      />
      )}

      {/* New Meeting Modal */}
      <Modal
        visible={showNewMeeting}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          if (!savingMeetingRef.current) setShowNewMeeting(false);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalContainer}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24}
        >
          <View style={styles.modalHeader}>
            <TouchableOpacity
              disabled={isSavingMeeting}
              style={isSavingMeeting ? styles.modalActionDisabled : undefined}
              onPress={() => {
                setShowNewMeeting(false);
                setEditingMeeting(null);
                resetForm();
              }}
            >
              <Text style={styles.modalCancel}>Anuluj</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>
              {editingMeeting ? 'Edytuj spotkanie' : 'Nowe spotkanie'}
            </Text>
            <TouchableOpacity
              onPress={handleSaveMeeting}
              disabled={isSavingMeeting}
              style={[styles.modalSaveButton, isSavingMeeting && styles.modalActionDisabled]}
            >
              {isSavingMeeting ? (
                <ActivityIndicator size="small" color={colors.primary.gold} />
              ) : (
                <Text style={styles.modalSave}>{editingMeeting ? 'Zapisz' : 'Dodaj'}</Text>
              )}
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={meetingFormScrollRef}
            style={styles.modalBody}
            contentContainerStyle={styles.modalBodyContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
            showsVerticalScrollIndicator
          >
            <Text style={styles.fieldLabel}>Tytuł *</Text>
            <TextInput
              style={styles.input}
              value={form.title}
              onChangeText={(t) => setForm((f) => ({ ...f, title: t }))}
              placeholder="Nazwa spotkania"
              placeholderTextColor={colors.text.tertiary}
              onFocus={handleFormInputFocus}
            />

            <Text style={styles.fieldLabel}>Rodzaj spotkania</Text>
            <View style={styles.participantChips}>
              {[
                { value: false, label: 'Firmowe', icon: 'briefcase' as const },
                { value: true, label: 'Prywatne', icon: 'lock' as const },
              ].map((option) => (
                <TouchableOpacity
                  key={option.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: form.is_private === option.value }}
                  onPress={() => setForm((current) => ({ ...current, is_private: option.value }))}
                  style={[styles.alertOption, styles.kindOption, form.is_private === option.value && styles.alertOptionSelected]}
                >
                  <Feather name={option.icon} size={12} color={form.is_private === option.value ? colors.primary.gold : colors.text.tertiary} />
                  <Text style={[styles.alertOptionText, form.is_private === option.value && styles.alertOptionTextSelected]}>{option.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.alertsSectionDescription}>
              {form.is_private
                ? 'Widzisz je tylko Ty i zaproszeni uczestnicy — także administrator go nie zobaczy.'
                : 'Widoczne w planie firmy dla osób z dostępem do kalendarza.'}
            </Text>

            <Text style={styles.fieldLabel}>Status</Text>
            <View style={styles.participantChips}>
              {MEETING_STATUSES.filter((option) => editingMeeting || option.value !== 'cancelled').map((option) => (
                <TouchableOpacity
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: form.status === option.value }}
                  onPress={() => setForm((current) => ({ ...current, status: option.value }))}
                  style={[styles.alertOption, styles.kindOption, form.status === option.value && styles.alertOptionSelected]}
                >
                  <View style={[styles.statusDot, { backgroundColor: option.color }]} />
                  <Text style={[styles.alertOptionText, form.status === option.value && styles.alertOptionTextSelected]}>{option.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.fieldLabel}>Termin *</Text>

            <View style={styles.dateTimeCard}>
              <View style={styles.dateTimeSection}>
                <Text style={styles.dateTimeSectionLabel}>Rozpoczęcie</Text>

                <View style={styles.dateTimeButtonsRow}>
                  <TouchableOpacity
                    style={[styles.dateTimeButton, styles.dateButton]}
                    onPress={() => openMeetingPicker('startDate')}
                    activeOpacity={0.7}
                  >
                    <Feather name="calendar" size={18} color={colors.primary.gold} />

                    <View style={styles.dateTimeButtonContent}>
                      <Text style={styles.dateTimeButtonLabel}>Data</Text>
                      <Text style={styles.dateTimeButtonValue} numberOfLines={1}>
                        {form.datetime_start?.toLocaleDateString('pl-PL', {
                          weekday: 'short',
                          day: '2-digit',
                          month: 'long',
                          year: 'numeric',
                        })}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.dateTimeButton, styles.hourButton]}
                    onPress={() => openMeetingPicker('startTime')}
                    activeOpacity={0.7}
                  >
                    <Feather name="clock" size={18} color={colors.primary.gold} />

                    <View style={styles.dateTimeButtonContent}>
                      <Text style={styles.dateTimeButtonLabel}>Godzina</Text>
                      <Text style={styles.dateTimeButtonValue}>
                        {form.datetime_start?.toLocaleTimeString('pl-PL', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.dateTimeDivider} />

              <View style={styles.dateTimeSection}>
                <Text style={styles.dateTimeSectionLabel}>Zakończenie</Text>

                <View style={styles.dateTimeButtonsRow}>
                  <TouchableOpacity
                    style={[styles.dateTimeButton, styles.dateButton]}
                    onPress={() => openMeetingPicker('endDate')}
                    activeOpacity={0.7}
                  >
                    <Feather name="calendar" size={18} color={colors.primary.gold} />

                    <View style={styles.dateTimeButtonContent}>
                      <Text style={styles.dateTimeButtonLabel}>Data</Text>
                      <Text style={styles.dateTimeButtonValue} numberOfLines={1}>
                        {form.datetime_end?.toLocaleDateString('pl-PL', {
                          weekday: 'short',
                          day: '2-digit',
                          month: 'long',
                          year: 'numeric',
                        })}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.dateTimeButton, styles.hourButton]}
                    onPress={() => openMeetingPicker('endTime')}
                    activeOpacity={0.7}
                  >
                    <Feather name="clock" size={18} color={colors.primary.gold} />

                    <View style={styles.dateTimeButtonContent}>
                      <Text style={styles.dateTimeButtonLabel}>Godzina</Text>
                      <Text style={styles.dateTimeButtonValue}>
                        {form.datetime_end?.toLocaleTimeString('pl-PL', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {activeMeetingPicker && (
              <View style={styles.meetingPickerContainer}>
                {Platform.OS === 'ios' && (
                  <View style={styles.meetingPickerHeader}>
                    <Text style={styles.meetingPickerTitle}>
                      {activeMeetingPicker.endsWith('Date') ? 'Wybierz datę' : 'Wybierz godzinę'}
                    </Text>

                    <TouchableOpacity onPress={() => setActiveMeetingPicker(null)}>
                      <Text style={styles.meetingPickerDone}>Gotowe</Text>
                    </TouchableOpacity>
                  </View>
                )}

                <DateTimePicker
                  value={
                    activeMeetingPicker.startsWith('start')
                      ? form.datetime_start || new Date()
                      : form.datetime_end || new Date()
                  }
                  mode={activeMeetingPicker.endsWith('Date') ? 'date' : 'time'}
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  is24Hour
                  locale="pl-PL"
                  minuteInterval={5}
                  minimumDate={
                    activeMeetingPicker === 'endDate'
                      ? form.datetime_start || new Date()
                      : undefined
                  }
                  themeVariant={appPalette().scheme}
                  onChange={(event, selectedDate) => {
                    if (Platform.OS === 'android') {
                      setActiveMeetingPicker(null);
                    }

                    if (event.type === 'dismissed' || !selectedDate) {
                      return;
                    }

                    setForm((current) => {
                      let start = new Date(current.datetime_start || new Date());
                      let end = new Date(current.datetime_end || new Date());

                      if (activeMeetingPicker === 'startDate') {
                        start.setFullYear(
                          selectedDate.getFullYear(),
                          selectedDate.getMonth(),
                          selectedDate.getDate(),
                        );
                      }

                      if (activeMeetingPicker === 'startTime') {
                        start.setHours(selectedDate.getHours(), selectedDate.getMinutes(), 0, 0);
                      }

                      if (activeMeetingPicker === 'endDate') {
                        end.setFullYear(
                          selectedDate.getFullYear(),
                          selectedDate.getMonth(),
                          selectedDate.getDate(),
                        );
                      }

                      if (activeMeetingPicker === 'endTime') {
                        end.setHours(selectedDate.getHours(), selectedDate.getMinutes(), 0, 0);
                      }

                      if (end.getTime() <= start.getTime()) {
                        end = new Date(start.getTime() + 60 * 60 * 1000);
                      }

                      return {
                        ...current,
                        datetime_start: start,
                        datetime_end: end,
                      };
                    });
                  }}
                />
              </View>
            )}

            <SearchableDropdown<Location>
              dropdownId="location"
              openedDropdown={openedDropdown}
              setOpenedDropdown={setOpenedDropdown}
              label="Lokalizacja"
              placeholder="Wyszukaj lokalizację..."
              items={locations}
              textValue={locationSearch}
              onTextChange={(text) => {
                setLocationSearch(text);

                if (selectedLocation) {
                  setSelectedLocation(null);
                }

                setForm((current) => ({
                  ...current,
                  location_text: text,
                }));
              }}
              onSelect={(location) => {
                const label = [location.name, location.city].filter(Boolean).join(', ');

                setSelectedLocation(location);
                setLocationSearch('');

                setForm((current) => ({
                  ...current,
                  location_text: label,
                }));
              }}
              onClear={() => {
                setSelectedLocation(null);
                setLocationSearch('');

                setForm((current) => ({
                  ...current,
                  location_text: '',
                }));
              }}
              renderItem={(location) => {
                const main = [location.name, location.city].filter(Boolean).join(', ');

                return location.address ? `${main} — ${location.address}` : main;
              }}
              getFilterText={(location) =>
                `${location.name} ${location.city || ''} ${location.address || ''}`
              }
              selectedLabel={
                selectedLocation
                  ? [selectedLocation.name, selectedLocation.city].filter(Boolean).join(', ')
                  : null
              }
              icon="map-pin"
              onFocus={handleFormInputFocus}
            />

            {/* Participants */}
            <SearchableDropdown<Employee>
              dropdownId="participants"
              openedDropdown={openedDropdown}
              setOpenedDropdown={setOpenedDropdown}
              label="Przypisz pracownika"
              placeholder="Wyszukaj pracownika..."
              items={employees.filter(
                (e) => e.id !== employee?.id && !selectedParticipants.some((p) => p.id === e.id),
              )}
              textValue={participantSearch}
              onTextChange={setParticipantSearch}
              onSelect={(emp) => {
                setSelectedParticipants((prev) => [...prev, emp]);
                setParticipantSearch('');
              }}
              onClear={() => setParticipantSearch('')}
              renderItem={(emp) => `${emp.name || ''} ${emp.surname || ''}`.trim() || 'Brak nazwy'}
              getFilterText={(emp) => `${emp.name || ''} ${emp.surname || ''}`}
              selectedLabel={null}
              icon="user"
              onFocus={handleFormInputFocus}
            />
            {selectedParticipants.length > 0 && (
              <View style={styles.participantChips}>
                {selectedParticipants.map((p) => (
                  <View key={p.id} style={styles.participantChip}>
                    <Feather name="user" size={12} color={colors.primary.gold} />
                    <Text style={styles.participantChipText} numberOfLines={1}>
                      {`${p.name || ''} ${p.surname || ''}`.trim()}
                    </Text>
                    <TouchableOpacity
                      onPress={() =>
                        setSelectedParticipants((prev) => prev.filter((x) => x.id !== p.id))
                      }
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <Feather name="x" size={14} color={colors.text.tertiary} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            {/* Zajętość uczestników z firmy (także Twoja) w tym terminie — docs/team-availability.md. */}
            <MeetingConflictsNotice
              employeeIds={[...(employee?.id ? [employee.id] : []), ...selectedParticipants.map((p) => p.id)]}
              start={form.datetime_start}
              end={form.datetime_end}
              excludeMeetingId={editingMeeting?.id ?? null}
              names={Object.fromEntries([
                ...selectedParticipants.map((p): [string, string] => [p.id, `${p.name || ''} ${p.surname || ''}`.trim() || 'Pracownik']),
                ...(employee?.id ? [[employee.id, 'Ty'] as [string, string]] : []),
              ])}
            />

            {editingMeeting && (editingMeeting.participants || []).some((p) => p.contact_id) ? (
              <View style={styles.mailRow}>
                <View style={styles.mailTextBox}>
                  <Text style={styles.mailTitle}>Powiadom e-mailem osoby spoza firmy</Text>
                  <Text style={styles.mailHint}>
                    Zmiana terminu, miejsca lub statusu — z Twojej skrzynki, z plikiem .ics do kalendarza
                    ({(editingMeeting.participants || []).filter((p) => p.contact_id).map(contactName).join(', ')}).
                  </Text>
                </View>
                <Switch
                  value={mailContacts}
                  onValueChange={setMailContacts}
                  trackColor={{ false: colors.border.default, true: colors.primary.gold }}
                />
              </View>
            ) : null}

            <Text style={styles.fieldLabel}>Notatki</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={form.notes}
              onChangeText={(t) => setForm((f) => ({ ...f, notes: t }))}
              placeholder="Dodatkowe informacje..."
              placeholderTextColor={colors.text.tertiary}
              multiline
              numberOfLines={3}
              onFocus={handleFormInputFocus}
            />

            <Text style={styles.fieldLabel}>Kolor spotkania</Text>
            <View style={styles.colorPicker}>
              {availableMeetingColors.map((option) => {
                const selected = form.color.toLowerCase() === option.value.toLowerCase();

                return (
                  <TouchableOpacity
                    key={option.value}
                    style={[styles.colorOption, selected && styles.colorOptionSelected]}
                    onPress={() => setForm((current) => ({ ...current, color: option.value }))}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`Kolor spotkania: ${option.label}`}
                    accessibilityState={{ selected }}
                  >
                    <View style={[styles.colorSwatch, { backgroundColor: option.value }]}>
                      {selected && <Feather name="check" size={16} color="#ffffff" />}
                    </View>
                    <Text style={[styles.colorLabel, selected && styles.colorLabelSelected]}>
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.alertsSection}>
              <Text style={styles.fieldLabel}>Powtarzanie spotkania</Text>
              {!!editingMeeting?.series_id && (
                <View style={styles.participantChips}>
                  {([{ value: 'single', label: 'Tylko to spotkanie' }, { value: 'future', label: 'To i kolejne' }] as const).map((option) => (
                    <TouchableOpacity key={option.value} accessibilityRole="button" accessibilityState={{ selected: editScope === option.value }}
                      onPress={() => { setEditScope(option.value); setForm((current) => ({ ...current, recurrence_days: editingMeeting.recurrence_days })); }}
                      style={[styles.alertOption, editScope === option.value && styles.alertOptionSelected]}>
                      <Text style={styles.alertOptionText}>{option.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              <View style={styles.participantChips}>
                {MEETING_RECURRENCE_OPTIONS.map((option) => (
                  <TouchableOpacity key={option.value} accessibilityRole="button"
                    accessibilityState={{ selected: form.recurrence_days === option.value, disabled: !!editingMeeting?.series_id && editScope === 'single' }}
                    disabled={!!editingMeeting?.series_id && editScope === 'single'}
                    onPress={() => setForm((current) => ({ ...current, recurrence_days: option.value }))}
                    style={[styles.alertOption, form.recurrence_days === option.value && styles.alertOptionSelected]}>
                    <Text style={[styles.alertOptionText, form.recurrence_days === option.value && styles.alertOptionTextSelected]}>{option.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {form.recurrence_days > 0 && <Text style={styles.alertsSectionDescription}>
                {meetingRecurrenceLabel(form.recurrence_days, form.datetime_start.toISOString())} (czas polski). Przypomnienia dotyczą każdego terminu.
              </Text>}
              {!!editingMeeting?.series_id && editScope === 'single' && <Text style={styles.alertsSectionDescription}>Aby zmienić cykl, wybierz „To i kolejne”.</Text>}
            </View>

            {/* Alerts */}
            <View style={styles.alertsSection}>
              <View style={styles.alertsSectionHeader}>
                <Feather name="bell" size={15} color={colors.primary.gold} />
                <View>
                  <Text style={styles.alertsSectionTitle}>Przypomnienia</Text>
                  <Text style={styles.alertsSectionDescription}>
                    Włącz i wybierz, kiedy przypomnieć.
                  </Text>
                </View>
              </View>

              <AlertTimePicker
                label="Alert 1"
                enabled={form.alert_1_enabled}
                onToggle={(value) =>
                  setForm((current) => ({
                    ...current,
                    alert_1_enabled: value,
                  }))
                }
                value={form.alert_1_minutes}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    alert_1_minutes: value,
                  }))
                }
              />

              <AlertTimePicker
                label="Alert 2"
                enabled={form.alert_2_enabled}
                onToggle={(value) =>
                  setForm((current) => ({
                    ...current,
                    alert_2_enabled: value,
                  }))
                }
                value={form.alert_2_minutes}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    alert_2_minutes: value,
                  }))
                }
              />

              <AlertTimePicker
                label="Alert krytyczny"
                enabled={form.alert_critical_enabled}
                onToggle={(value) =>
                  setForm((current) => ({
                    ...current,
                    alert_critical_enabled: value,
                  }))
                }
                value={form.alert_critical_minutes}
                onValueChange={(value) =>
                  setForm((current) => ({
                    ...current,
                    alert_critical_minutes: value,
                  }))
                }
                isCritical
              />
            </View>

            <View style={{ height: 60 }} />
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Meeting Detail Modal */}
      <Modal
        visible={!!selectedMeeting}
        onRequestClose={() => setSelectedMeeting(null)}
        animationType="slide"
        presentationStyle="pageSheet"
      >
        {selectedMeeting && (
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={() => {
                  setSelectedMeeting(null);

                  if (initialMeetingId) {
                    onBack?.();
                  }
                }}
              >
                <Text style={styles.modalCancel}>Zamknij</Text>
              </TouchableOpacity>

              <Text style={styles.modalTitle}>Szczegóły</Text>

              <View style={styles.detailHeaderActions}>
                <TouchableOpacity
                  style={styles.detailHeaderButton}
                  onPress={() => openEditMeeting(selectedMeeting)}
                >
                  <Feather name="edit-2" size={19} color={colors.primary.gold} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.detailHeaderButton}
                  onPress={() => handleDeleteMeeting(selectedMeeting.id)}
                >
                  <Feather name="trash-2" size={20} color={colors.status.error} />
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView
              style={styles.modalBody}
              keyboardShouldPersistTaps="handled"
              onScrollBeginDrag={() => setOpenedDropdown(null)}
            >
              <Text style={[styles.detailTitle, meetingStatus(selectedMeeting.status) === 'cancelled' && styles.textCancelled]}>{selectedMeeting.title}</Text>
              <View style={styles.detailBadges}>
                <View style={[styles.statusBadge, { backgroundColor: `${meetingStatusOption(selectedMeeting.status).color}26` }]}>
                  <Text style={[styles.statusBadgeText, { color: meetingStatusOption(selectedMeeting.status).color }]}>
                    {meetingStatusOption(selectedMeeting.status).label}
                  </Text>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: `${colors.text.tertiary}26` }]}>
                  <Feather name={selectedMeeting.is_private ? 'lock' : 'briefcase'} size={11} color={colors.text.secondary} />
                  <Text style={[styles.statusBadgeText, { color: colors.text.secondary }]}>{selectedMeeting.is_private ? 'Prywatne' : 'Firmowe'}</Text>
                </View>
              </View>
              {(() => {
                const mine = myMeetingResponse(selectedMeeting, employee?.id);
                if (!mine || selectedMeeting.created_by === employee?.id || meetingStatus(selectedMeeting.status) === 'cancelled') return null;
                if (mine !== 'pending' && changingResponseId !== selectedMeeting.id) {
                  return (
                    <View style={[styles.rsvpBox, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
                      <Text style={[styles.rsvpTitle, { marginBottom: 0, flexShrink: 1 }]}>
                        Twoja odpowiedź: {meetingResponseOption(mine).label}
                      </Text>
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => setChangingResponseId(selectedMeeting.id)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={{ color: colors.primary.gold, fontSize: 13 }}>Zmień odpowiedź</Text>
                      </TouchableOpacity>
                    </View>
                  );
                }
                return (
                  <View style={styles.rsvpBox}>
                    <Text style={styles.rsvpTitle}>
                      {mine === 'pending' ? 'Czy będziesz na spotkaniu?' : `Twoja odpowiedź: ${meetingResponseOption(mine).label}`}
                    </Text>
                    <View style={styles.rsvpRow}>
                      {MEETING_RESPONSES.filter((option) => option.value !== 'pending').map((option) => {
                        const selected = mine === option.value;
                        return (
                          <TouchableOpacity
                            key={option.value}
                            accessibilityRole="button"
                            accessibilityState={{ selected, disabled: !!respondingTo }}
                            disabled={!!respondingTo}
                            onPress={() => { void respondToMeeting(selectedMeeting, option.value); }}
                            style={[styles.rsvpButton, selected && { backgroundColor: option.color }]}
                          >
                            {respondingTo === option.value ? (
                              <ActivityIndicator size="small" color={selected ? colors.background.primary : colors.primary.gold} />
                            ) : (
                              <Text style={[styles.rsvpButtonText, selected && { color: colors.background.primary }]}>{option.action}</Text>
                            )}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                );
              })()}
              {!!selectedMeeting.series_id && <View style={styles.detailRow}>
                <Feather name="repeat" size={16} color={colors.primary.gold} />
                <Text style={styles.detailText}>{meetingRecurrenceLabel(selectedMeeting.recurrence_days, selectedMeeting.datetime_start)} (czas polski)</Text>
              </View>}

              <View style={styles.detailRow}>
                <Feather name="clock" size={16} color={colors.primary.gold} />
                <Text style={styles.detailText}>
                  {formatDate(selectedMeeting.datetime_start || '')} •{' '}
                  {formatTime(selectedMeeting.datetime_start || '')}
                  {selectedMeeting.datetime_end &&
                    ` – ${formatTime(selectedMeeting.datetime_end || '')}`}
                </Text>
              </View>

              {selectedMeeting.location_text && (
                <View style={styles.detailRow}>
                  <Feather name="map-pin" size={16} color={colors.primary.gold} />
                  <Text style={styles.detailText}>{selectedMeeting.location_text}</Text>
                </View>
              )}

              {selectedMeeting.notes && (
                <View style={styles.detailNotesSection}>
                  <Text style={styles.detailSectionLabel}>Notatki</Text>
                  <Text style={styles.detailNotes}>{selectedMeeting.notes}</Text>
                </View>
              )}

              {/* Tablica spotkania (u562): rysowanie na żywo z komputerami — istniejąca albo nowa. */}
              <TouchableOpacity
                style={styles.whiteboardButton}
                onPress={() => {
                  const target = { meetingId: selectedMeeting.id, title: selectedMeeting.title };
                  setSelectedMeeting(null);
                  if (initialMeetingId) onBack?.();
                  setTimeout(() => navigateToWhiteboard(target), Platform.OS === 'ios' ? 400 : 0);
                }}
                accessibilityLabel="Tablica spotkania"
              >
                <Feather name="edit-3" size={16} color={colors.primary.gold} />
                <Text style={styles.whiteboardButtonText}>Tablica spotkania</Text>
              </TouchableOpacity>

              {/* Czat organizatora i zaproszonych (także przed odpowiedzią) z plikami — tylko dla uczestników. */}
              {(myMeetingResponse(selectedMeeting, employee?.id) || selectedMeeting.created_by === employee?.id) && (
                <MeetingChatCard meetingId={selectedMeeting.id} onOpen={openMeetingChat} />
              )}

              {selectedMeeting.participants && selectedMeeting.participants.length > 0 && (
                <View style={styles.detailNotesSection}>
                  <Text style={styles.detailSectionLabel}>
                    Uczestnicy{meetingResponseSummaryText(selectedMeeting) ? ` · ${meetingResponseSummaryText(selectedMeeting)}` : ''}
                  </Text>
                  <View style={styles.participantChips}>
                    {selectedMeeting.participants.map((p, index) => {
                      const emp = p.employee_id ? employees.find((e) => e.id === p.employee_id) : null;
                      const label = emp ? `${emp.name || ''} ${emp.surname || ''}`.trim() : p.contact_id ? contactName(p) : 'Pracownik';
                      return (
                        <View key={p.employee_id || p.contact_id || String(index)} style={styles.participantChip}>
                          <View
                            style={[
                              styles.statusDot,
                              { backgroundColor: meetingResponseOption(p.employee_id === selectedMeeting.created_by ? 'accepted' : p.response).color },
                            ]}
                          />
                          <Text style={styles.participantChipText} numberOfLines={1}>
                            {label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              )}

              <View style={styles.detailAlertsSection}>
                <Text style={styles.detailSectionLabel}>Alerty</Text>
                {selectedMeeting.alert_1_minutes != null ? (
                  <View style={styles.alertRow}>
                    <Feather name="bell" size={14} color={colors.text.secondary} />
                    <Text style={styles.alertRowText}>
                      Alert 1: {minutesToLabel(selectedMeeting.alert_1_minutes)}{selectedMeeting.alert_1_minutes > 0 ? ' przed' : ''}
                    </Text>
                  </View>
                ) : null}
                {selectedMeeting.alert_2_minutes != null ? (
                  <View style={styles.alertRow}>
                    <Feather name="bell" size={14} color={colors.text.secondary} />
                    <Text style={styles.alertRowText}>
                      Alert 2: {minutesToLabel(selectedMeeting.alert_2_minutes)}{selectedMeeting.alert_2_minutes > 0 ? ' przed' : ''}
                    </Text>
                  </View>
                ) : null}
                {selectedMeeting.alert_critical_minutes != null ? (
                  <View style={styles.alertRow}>
                    <Feather name="alert-triangle" size={14} color={colors.status.error} />
                    <Text style={[styles.alertRowText, { color: colors.status.error }]}>
                      Krytyczny: {minutesToLabel(selectedMeeting.alert_critical_minutes)}{selectedMeeting.alert_critical_minutes > 0 ? ' przed' : ''}
                    </Text>
                  </View>
                ) : null}
                {selectedMeeting.alert_1_minutes == null &&
                  selectedMeeting.alert_2_minutes == null &&
                  selectedMeeting.alert_critical_minutes == null && (
                    <Text style={styles.alertRowText}>Brak alertów</Text>
                  )}
              </View>
            </ScrollView>
          </View>
        )}
      </Modal>
      {toast ? (
        <View pointerEvents="none" style={styles.toast} accessibilityLiveRegion="polite">
          <Feather name="check-circle" size={18} color={colors.status.success} />
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}
    </View>
  );
}

// --- Styles ---

const styles = StyleSheet.create({
  whiteboardButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12, paddingVertical: 10,
    borderRadius: 10, borderWidth: 1, borderColor: 'rgba(211,187,115,0.35)', backgroundColor: 'rgba(211,187,115,0.08)',
  },
  whiteboardButtonText: { color: colors.primary.gold, fontSize: 14, fontWeight: '500' },
  toast: {
    position: 'absolute', left: spacing.md, right: spacing.md, bottom: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    padding: spacing.md, borderRadius: 14, backgroundColor: colors.background.elevated, borderWidth: 1, borderColor: colors.primary.gold + '50',
  },
  toastText: { flex: 1, color: colors.text.primary, fontSize: typography.fontSizes.sm },
  mailRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm, padding: spacing.sm, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.background.secondary,
  },
  mailTextBox: { flex: 1, gap: 2 },
  mailTitle: { color: colors.text.primary, fontSize: 14, fontWeight: '600' },
  mailHint: { color: colors.text.tertiary, fontSize: 12 },
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },

  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background.primary,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: Platform.OS === 'ios' ? 56 : spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: colors.background.primary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },

  headerTitle: {

    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.xl,
    fontWeight: '400',
    color: colors.text.primary,
  },

  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },

  addButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary.gold,
    justifyContent: 'center',
    alignItems: 'center',
  },

  list: {
    padding: spacing.md,
    paddingBottom: 100,
  },

  viewSwitch: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },

  sectionTitle: {

    fontFamily: 'MBFAtom',
    fontSize: typography.fontSizes.xs,
    fontWeight: '400',
    color: colors.primary.gold,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: spacing.sm,
    paddingVertical: spacing.xs,
  },

  meetingCard: {
    flexDirection: 'row',
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    marginBottom: spacing.sm,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border.default,
  },

  meetingCardPast: {
    opacity: 0.5,
  },

  meetingStripe: {
    width: 4,
  },

  meetingContent: {
    flex: 1,
    padding: spacing.md,
  },

  meetingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },

  meetingTitle: {

    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.md,
    fontWeight: '400',
    color: colors.text.primary,
    flex: 1,
    marginRight: spacing.sm,
  },

  textPast: {
    color: colors.text.tertiary,
  },

  meetingMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },

  meetingMetaText: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
  },

  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
    gap: spacing.sm,
  },

  emptyText: {
    fontSize: typography.fontSizes.md,
    color: colors.text.secondary,
    marginTop: spacing.sm,
  },

  emptySubtext: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
  },

  modalContainer: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },

  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: Platform.OS === 'ios' ? 56 : spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },

  modalTitle: {

    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.md,
    fontWeight: '400',
    color: colors.text.primary,
  },

  modalCancel: {
    fontSize: typography.fontSizes.md,
    color: colors.text.secondary,
  },

  modalSave: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold as any,
    color: colors.primary.gold,
  },

  modalSaveButton: {
    minWidth: 56,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },

  modalActionDisabled: {
    opacity: 0.55,
  },

  modalBody: {
    flex: 1,
  },

  modalBodyContent: {
    padding: spacing.lg,
    paddingBottom: 120,
  },

  fieldLabel: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.secondary,
    marginBottom: 6,
    marginTop: spacing.md,
  },

  input: {
    backgroundColor: colors.background.secondary,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderRadius: 10,
    padding: spacing.md,
    color: colors.text.primary,
    fontSize: typography.fontSizes.md,
  },

  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },

  colorPicker: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderRadius: 12,
    backgroundColor: colors.background.secondary,
  },

  colorOption: {
    width: 66,
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    borderRadius: 10,
  },

  colorOptionSelected: {
    backgroundColor: `${colors.primary.gold}12`,
  },

  colorSwatch: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.22)',
  },

  colorLabel: {
    fontSize: 10,
    color: colors.text.tertiary,
  },

  colorLabelSelected: {
    color: colors.text.primary,
    fontWeight: typography.fontWeights.semibold as any,
  },

  alertsSection: {
    marginTop: spacing.lg,
    padding: spacing.sm,
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
  },

  alertsSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
    marginBottom: spacing.sm,
  },

  alertsSectionTitle: {

    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.sm,
    fontWeight: '400',
    color: colors.text.primary,
  },

  alertsSectionDescription: {
    marginTop: 1,
    fontSize: 10,
    color: colors.text.tertiary,
  },

  alertSliderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  alertSliderLabelRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },

  alertSliderLabel: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium as any,
    color: colors.text.secondary,
  },

  alertCurrentValue: {
    fontSize: 10,
    color: colors.primary.gold,
  },

  alertCriticalText: {
    color: colors.status.error,
  },

  detailTitle: {

    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.xl,
    fontWeight: '400',
    color: colors.text.primary,
    marginBottom: spacing.lg,
  },

  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: spacing.md,
  },

  detailText: {
    flex: 1,
    fontSize: typography.fontSizes.md,
    color: colors.text.secondary,
  },

  detailNotesSection: {
    marginTop: spacing.lg,
    padding: spacing.md,
    backgroundColor: colors.background.secondary,
    borderRadius: 10,
  },

  detailSectionLabel: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.tertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },

  detailNotes: {
    fontSize: typography.fontSizes.md,
    color: colors.text.secondary,
    lineHeight: 22,
  },

  participantChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  participantChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary.gold + '15',
    borderWidth: 1,
    borderColor: colors.primary.gold + '30',
    borderRadius: 16,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  participantChipText: {
    fontSize: typography.fontSizes.xs,
    color: colors.text.primary,
    fontWeight: '500',
    maxWidth: 120,
  },

  detailAlertsSection: {
    marginTop: spacing.lg,
    padding: spacing.md,
    backgroundColor: colors.background.secondary,
    borderRadius: 10,
  },

  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },

  alertRowText: {
    fontSize: typography.fontSizes.md,
    color: colors.text.secondary,
  },

  alertPickerBlock: {
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderRadius: 10,
    backgroundColor: colors.background.primary,
  },

  alertPickerBlockEnabled: {
    borderColor: `${colors.primary.gold}30`,
  },

  alertPickerBlockCritical: {
    borderColor: `${colors.status.error}28`,
  },

  alertSwitch: {
    transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }],
  },

  alertOptions: {
    gap: 6,
    paddingTop: spacing.sm,
    paddingRight: spacing.sm,
  },

  alertOption: {
    minHeight: 30,
    justifyContent: 'center',
    paddingHorizontal: 11,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border.default,
    backgroundColor: colors.background.secondary,
  },

  alertOptionSelected: {
    borderColor: colors.primary.gold,
    backgroundColor: `${colors.primary.gold}22`,
  },

  alertOptionCriticalSelected: {
    borderColor: colors.status.error,
    backgroundColor: `${colors.status.error}18`,
  },

  alertOptionText: {
    fontSize: 11,
    color: colors.text.tertiary,
  },

  alertOptionTextSelected: {
    color: colors.text.primary,
    fontWeight: typography.fontWeights.semibold as any,
  },

  daysControl: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border.default,
    backgroundColor: colors.background.primary,
    paddingHorizontal: spacing.xs,
  },

  daysButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },

  daysValue: {
    alignItems: 'center',
    justifyContent: 'center',
  },

  daysValueNumber: {
    fontSize: 16,
    fontWeight: typography.fontWeights.semibold as any,
    color: colors.text.primary,
  },

  daysValueLabel: {
    fontSize: 10,
    color: colors.text.tertiary,
  },

  timePickerButton: {
    minWidth: 108,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: `${colors.primary.gold}55`,
    backgroundColor: `${colors.primary.gold}10`,
    paddingHorizontal: spacing.md,
  },

  timePickerButtonCritical: {
    borderColor: `${colors.status.error}55`,
    backgroundColor: `${colors.status.error}10`,
  },

  timePickerButtonText: {
    fontSize: 16,
    fontWeight: typography.fontWeights.semibold as any,
    color: colors.primary.gold,
    fontVariant: ['tabular-nums'],
  },

  dateTimeCard: {
    backgroundColor: colors.background.secondary,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderRadius: 14,
    overflow: 'hidden',
  },

  dateTimeSection: {
    padding: spacing.md,
  },

  dateTimeSectionLabel: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold as any,
    color: colors.text.secondary,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },

  dateTimeButtonsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },

  dateTimeButton: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border.default,
    backgroundColor: colors.background.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },

  dateButton: {
    flex: 1,
  },

  hourButton: {
    width: 116,
  },

  dateTimeButtonContent: {
    flex: 1,
  },

  dateTimeButtonLabel: {
    fontSize: 10,
    color: colors.text.tertiary,
    marginBottom: 2,
  },

  dateTimeButtonValue: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold as any,
    color: colors.text.primary,
  },

  dateTimeDivider: {
    height: 1,
    backgroundColor: colors.border.default,
  },

  meetingPickerContainer: {
    marginTop: spacing.sm,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.background.secondary,
    borderWidth: 1,
    borderColor: colors.border.default,
  },

  meetingPickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.default,
  },

  meetingPickerTitle: {

    fontFamily: 'MBFAtom',
    textTransform: 'uppercase',
    fontSize: typography.fontSizes.sm,
    fontWeight: '400',
    color: colors.text.primary,
  },

  meetingPickerDone: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold as any,
    color: colors.primary.gold,
  },
  detailHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },

  detailHeaderButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
  },
  textCancelled: {
    textDecorationLine: 'line-through',
  },

  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },

  statusBadgeText: {
    fontSize: 10,
    fontWeight: typography.fontWeights.semibold as any,
  },

  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },

  kindOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  detailBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: -spacing.sm,
    marginBottom: spacing.md,
  },

  rsvpBox: {
    backgroundColor: `${colors.primary.gold}14`,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },

  rsvpTitle: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.primary,
  },

  rsvpRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },

  rsvpButton: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.background.secondary,
  },

  rsvpButtonText: {
    fontSize: typography.fontSizes.sm,
    color: colors.text.primary,
    fontWeight: typography.fontWeights.semibold as any,
  },
});
