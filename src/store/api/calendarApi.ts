import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react';
import { supabase } from '@/lib/supabase/browser';
import { fetchSalesColleagueEvents, salesColleagueSellerLabel } from '@/lib/CRM/events/salesColleagueEvents';
import { organizationLabel } from '@/lib/CRM/organizations/organizationName';

export interface CalendarEvent {
  id: string;
  name: string;
  event_date: string;
  event_end_date: string | null;
  status: string;
  created_by?: string | null;
  color?: string;
  location?: string;
  organization?: { id?: string; name: string; alias?: string | null } | null;
  contact_person?: { id?: string; full_name?: string | null } | null;
  category?: { name: string; color?: string } | null;
  is_meeting?: boolean;
  is_inquiry?: boolean;
  meeting_data?: any;
  inquiry_data?: any;
  assigned_employees?: { id: string; name: string; surname: string }[];
  event_vehicles?: any[];
  event_equipment?: any[];
  /** Wydarzenie innego sprzedawcy (get_sales_colleague_events) — tylko do odczytu, bez kwot. */
  sales_colleague?: boolean;
  sales_colleague_seller?: string | null;
}

export interface CalendarFilters {
  start_date?: string;
  end_date?: string;
  statuses?: string[];
  categories?: string[];
  clients?: string[];
  employees?: string[];
  current_user_id?: string;
}

/** Filtr „Klient”: wydarzenie organizacji albo osoby wybranej w filtrze (po identyfikatorze, nie po nazwie). */
export const calendarEventMatchesClients = (
  event: { organization?: { id?: string } | null; contact_person?: { id?: string } | null },
  clients: readonly string[],
): boolean =>
  Boolean(
    (event.organization?.id && clients.includes(event.organization.id)) ||
      (event.contact_person?.id && clients.includes(event.contact_person.id)),
  );

export interface CalendarFilterOptions {
  categories: Array<{ id: string; name: string; color: string }>;
  clients: Array<{ id: string; name: string; type: string }>;
  employees: Array<{ id: string; name: string; surname: string }>;
}

export const calendarApi = createApi({
  reducerPath: 'calendarApi',
  baseQuery: fakeBaseQuery(),
  tagTypes: ['CalendarEvents', 'CalendarFilters', 'Meetings', 'TimelineResources'],
  keepUnusedDataFor: 30,
  refetchOnMountOrArgChange: 30,
  endpoints: (builder) => ({
    getCalendarEvents: builder.query<CalendarEvent[], CalendarFilters | void>({
      async queryFn(filters) {
        try {
          const params = filters || {};

          // Fetch events and meetings directly - RLS will handle security
          let eventsQuery = supabase.from('events').select(`
                id,
                name,
                event_date,
                event_end_date,
                location,
                status,
                category_id,
                organization_id,
                contact_person_id,
                created_by,
                created_at,
                organizations:organizations!events_organization_id_fkey(id, name, alias),
                contacts:contact_person_id(id, first_name, last_name, full_name),
                event_categories:category_id(
                  id,
                  name,
                  color,
                  custom_icons:icon_id(id, name, svg_code)
                )
              `);
          let meetingsQuery = supabase
              .from('meetings')
              .select(
                `
                id,
                title,
                notes,
                datetime_start,
                datetime_end,
                recurrence_days,
                series_id,
                location_text,
                created_by,
                created_at,
                locations:location_id(id, name),
                meeting_participants(
                  employee_id,
                  employees:employee_id(id, name, surname)
                )
              `,
              )
              .is('deleted_at', null);
          const inquiriesQuery = supabase
              .from('tasks')
              .select(`
                id,
                title,
                description,
                due_date,
                inquiry_details,
                inquiry_stage,
                inquiry_owner_id,
                win_probability,
                event_id,
                created_by,
                created_at,
                organizations:organizations!tasks_organization_id_fkey(id, name, alias),
                contacts:contacts!tasks_contact_id_fkey(id, first_name, last_name, full_name)
              `)
              .eq('is_inquiry', true);
          if (params.start_date && params.end_date) {
            eventsQuery = eventsQuery.lt('event_date', params.end_date)
              .or(`event_end_date.gte.${params.start_date},and(event_end_date.is.null,event_date.gte.${params.start_date})`);
            // Existing recurrence_days records are expanded by the views.
            meetingsQuery = meetingsQuery.or(`recurrence_days.gt.0,and(datetime_start.lt.${params.end_date},or(datetime_end.gte.${params.start_date},and(datetime_end.is.null,datetime_start.gte.${params.start_date})))`);
          }
          const [eventsResult, meetingsResult, inquiriesResult, colleagueRows] = await Promise.all([
            eventsQuery,
            meetingsQuery,
            inquiriesQuery,
            // Wydarzenia innych sprzedawców: wiersza `events` nie da się odczytać — wybrane pola z RPC.
            fetchSalesColleagueEvents(supabase, params.start_date ?? null, params.end_date ?? null),
          ]);

          if (eventsResult.error) {
            console.error('Error fetching events:', eventsResult.error);
            console.error('Full error details:', JSON.stringify(eventsResult.error, null, 2));
          }

          if (meetingsResult.error) {
            console.error('Error fetching meetings:', meetingsResult.error);
          }

          if (inquiriesResult.error) {
            console.error('Error fetching potential inquiries:', inquiriesResult.error);
          }

          // Map events
          const events: CalendarEvent[] = (eventsResult.data || []).map((event: any) => ({
            id: event.id,
            name: event.name,
            event_date: event.event_date,
            event_end_date: event.event_end_date,
            status: event.status,
            created_by: event.created_by,
            color: event.event_categories?.color,
            location: event.location || '',
            organization: event.organizations
              ? { id: event.organizations.id, name: event.organizations.name, alias: event.organizations.alias }
              : null,
            contact_person: event.contacts
              ? { id: event.contacts.id, full_name: event.contacts.full_name || [event.contacts.first_name, event.contacts.last_name].filter(Boolean).join(' ') }
              : null,
            category: event.event_categories
              ? {
                  name: event.event_categories.name,
                  color: event.event_categories.color,
                }
              : null,
            is_meeting: false,
            assigned_employees: [],
            event_vehicles: [],
            event_equipment: [],
          }));

          // Map meetings
          const meetings: CalendarEvent[] = meetingsResult.error
            ? []
            : (meetingsResult.data || []).map((meeting: any) => ({
                id: meeting.id,
                name: meeting.title,
                event_date: meeting.datetime_start,
                event_end_date: meeting.datetime_end || meeting.datetime_start,
                status: 'meeting',
                created_by: meeting.created_by,
                color: '#d3bb73',
                location: meeting.locations?.name || meeting.location_text || '',
                organization: null,
                category: { name: 'Spotkanie', color: '#d3bb73' },
                is_meeting: true,
                meeting_data: meeting,
                assigned_employees:
                  meeting.meeting_participants
                    ?.map((p: any) => ({
                      id: p.employees?.id,
                      name: p.employees?.name,
                      surname: p.employees?.surname,
                    }))
                    .filter((e: any) => e.id) || [],
              }));

          const inquiries: CalendarEvent[] = inquiriesResult?.error
            ? []
            : ((inquiriesResult?.data || []) as any[])
                .filter(
                  (task: any) =>
                    (task.due_date || task.inquiry_details?.termin) &&
                    !task.event_id &&
                    !['won', 'lost'].includes(task.inquiry_stage),
                )
                .map((task: any) => {
                  const termin = task.inquiry_details?.termin || task.due_date;
                  const contactName =
                    task.contacts?.full_name ||
                    [task.contacts?.first_name, task.contacts?.last_name].filter(Boolean).join(' ');
                  const clientLabel =
                    task.organizations?.alias ||
                    task.organizations?.name ||
                    contactName ||
                    task.inquiry_details?.client_text ||
                    task.inquiry_details?.client_phone ||
                    task.inquiry_details?.client_email ||
                    'nieznany';
                  const subject = String(task.title || 'Zapytanie').replace(/^Zapytanie:\s*/i, '');
                  return {
                    id: `inquiry-${task.id}`,
                    name: `Potencjalne · ${subject}`,
                    event_date: termin,
                    event_end_date: termin,
                    status: 'inquiry',
                    created_by: task.created_by,
                    color: '#f59e0b',
                    location: task.inquiry_details?.location_text || '',
                    organization: task.organizations
                      ? { name: task.organizations.name, alias: task.organizations.alias }
                      : null,
                    contact_person: contactName ? { full_name: contactName } : null,
                    category: { name: 'Potencjalne zapytanie', color: '#f59e0b' },
                    is_meeting: false,
                    is_inquiry: true,
                    inquiry_data: {
                      ...task,
                      task_id: task.id,
                      client_label: clientLabel,
                    },
                    assigned_employees: task.inquiry_owner_id
                      ? [{ id: task.inquiry_owner_id, name: '', surname: '' }]
                      : [],
                    event_vehicles: [],
                    event_equipment: [],
                  } as any;
                });

          const ownEventIds = new Set(events.map((event) => event.id));
          const colleagueEvents: CalendarEvent[] = colleagueRows
            .filter((row) => row.event_date && !ownEventIds.has(row.id))
            .map((row) => ({
              id: row.id,
              name: row.name,
              event_date: row.event_date as string,
              event_end_date: row.event_end_date,
              status: row.status || 'offer_accepted',
              created_by: null,
              color: row.category?.color || undefined,
              location: row.location || '',
              organization: row.client_name ? { name: row.client_name, alias: null } : null,
              contact_person: null,
              category: row.category?.name ? { name: row.category.name, color: row.category.color || undefined } : null,
              is_meeting: false,
              assigned_employees: [],
              event_vehicles: [],
              event_equipment: [],
              sales_colleague: true,
              sales_colleague_seller: salesColleagueSellerLabel(row),
            }));

          const allEvents = [...events, ...colleagueEvents, ...meetings, ...inquiries];

          let filteredEvents = allEvents;

          if (params.categories && params.categories.length > 0) {
            filteredEvents = filteredEvents.filter(
              (event) => event.category && params.categories!.includes(event.category.name),
            );
          }

          if (params.clients && params.clients.length > 0) {
            filteredEvents = filteredEvents.filter((event) => calendarEventMatchesClients(event, params.clients!));
          }

          if (params.employees && params.employees.length > 0) {
            filteredEvents = filteredEvents.filter((event) => {
              if (event.is_meeting && event.meeting_data?.meeting_participants) {
                return event.meeting_data.meeting_participants.some(
                  (p: any) => p.employee_id && params.employees!.includes(p.employee_id),
                );
              }
              return event.assigned_employees?.some((emp) => params.employees!.includes(emp.id));
            });
          }

          return { data: filteredEvents };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      providesTags: ['CalendarEvents'],
    }),

    getCalendarFilterOptions: builder.query<CalendarFilterOptions, void>({
      async queryFn() {
        try {
          const [categoriesResult, clientsResult, organizationsResult, employeesResult] = await Promise.all([
            supabase
              .from('event_categories')
              .select('id, name, color')
              .eq('is_active', true)
              .order('name'),

            supabase.from('contacts').select('id, name:full_name').order('full_name'),
            supabase.from('organizations').select('id, name, alias').order('name'),

            supabase
              .from('employees')
              .select('id, name, surname')
              .eq('is_active', true)
              .order('name'),
          ]);

          return {
            data: {
              categories: categoriesResult.data || [],
              // Klienci: organizacje pod aliasem i osoby — filtr kalendarza porównuje identyfikatory.
              clients: [
                ...(organizationsResult.data || []).map((organization) => ({ id: organization.id, name: organizationLabel(organization), type: 'organization' })),
                ...(clientsResult.data || []).map((client) => ({ id: client.id, name: client.name || '', type: 'individual' })),
              ].sort((a, b) => a.name.localeCompare(b.name, 'pl')),
              employees: employeesResult.data || [],
            },
          };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      providesTags: ['CalendarFilters'],
    }),

    createMeeting: builder.mutation<
    any,
    {
      title: string;
      datetime_start: string;
      datetime_end?: string | null;
      is_all_day?: boolean;
      color?: string;
      notes?: string | null;
      location_id?: string | null;
      location_text?: string | null;
      related_event_ids?: string[] | null;
      is_private?: boolean;
      status?: 'tentative' | 'confirmed' | 'cancelled';
      participants?: Array<{
        employee_id?: string;
        contact_id?: string;
      }>;
      recurrence_days?: number;
      alert_1_minutes?: number | null;
      alert_2_minutes?: number | null;
      alert_critical_minutes?: number | null;
    }
  >({
    async queryFn(meetingData) {
      try {
        const { participants, ...meeting } = meetingData;
  
        const { data, error } = await supabase.rpc('create_private_meeting', {
          p_data: meeting,
          p_participants: participants ?? [],
        });
        if (error) return { error: { status: 'CUSTOM_ERROR', error: error.message } };

        return { data };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : 'Nieznany błąd';
  
        return {
          error: {
            status: 'CUSTOM_ERROR',
            error: message,
          },
        };
      }
    },
  
    invalidatesTags: ['CalendarEvents', 'Meetings'],
  }),

    updateMeeting: builder.mutation<
      any,
      {
        id: string;
        title?: string;
        datetime_start?: string;
        datetime_end?: string;
        is_all_day?: boolean;
        color?: string;
        notes?: string;
        location_id?: string;
        location_text?: string;
      }
    >({
      async queryFn({ id, ...updates }) {
        try {
          const { error } = await supabase.from('meetings').update(updates).eq('id', id);

          if (error) return { error: { status: 'CUSTOM_ERROR', error: error.message } };

          return { data: { ok: true } };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      invalidatesTags: ['CalendarEvents', 'Meetings'],
    }),

    deleteMeeting: builder.mutation<void, string>({
      async queryFn(meetingId) {
        try {
          const { error } = await supabase.rpc('delete_meeting_occurrences', { p_id: meetingId, p_scope: 'single' });

          if (error) return { error: { status: 'CUSTOM_ERROR', error: error.message } };

          return { data: undefined };
        } catch (error: any) {
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      invalidatesTags: ['CalendarEvents', 'Meetings'],
    }),

    getTimelineResources: builder.query<
      {
        vehicles: any[];
        employees: any[];
        equipment: any[];
        eventsWithAssignments: any[];
      },
      { startDate: string; endDate: string }
    >({
      async queryFn({ startDate, endDate }) {
        try {
          const { data: timelineData, error: timelineError } = await supabase.rpc(
            'get_calendar_timeline_resources',
            {
              p_start_date: startDate,
              p_end_date: endDate,
            },
          );

          if (timelineError) {
            console.error('Error fetching timeline resources:', timelineError);
            return {
              data: {
                vehicles: [],
                employees: [],
                equipment: [],
                eventsWithAssignments: [],
              },
            };
          }

          const eventIds = Array.from(
            new Set((timelineData || []).map((row: any) => row.event_id).filter(Boolean)),
          );
          const boundsByEvent = new Map<string, any>();
          if (eventIds.length > 0) {
            const { data: boundsData, error: boundsError } = await supabase
              .from('event_timeline_bounds')
              .select('event_id, timeline_start, timeline_end')
              .in('event_id', eventIds);
            if (boundsError) throw boundsError;
            (boundsData || []).forEach((bounds: any) => boundsByEvent.set(bounds.event_id, bounds));
          }

          const vehicles = new Map();
          const employees = new Map();
          const equipment = new Map();
          const eventsMap = new Map();

          (timelineData || []).forEach((row: any) => {
            if (row.resource_type === 'vehicle' && !vehicles.has(row.resource_id)) {
              vehicles.set(row.resource_id, {
                id: row.resource_id,
                name: row.resource_name,
                registration_number: row.resource_metadata?.registration_number,
                vehicle_type: row.resource_metadata?.vehicle_type,
                status: row.resource_metadata?.status,
              });
            } else if (row.resource_type === 'employee' && !employees.has(row.resource_id)) {
              const fullName = row.resource_name || '';
              const nameParts = fullName.split(' ');
              const surname = nameParts.length > 1 ? nameParts.pop() : '';
              const firstName = nameParts.join(' ');

              employees.set(row.resource_id, {
                id: row.resource_id,
                name: firstName || fullName,
                surname: surname,
                nickname: row.resource_metadata?.nickname,
                role: row.resource_metadata?.role,
              });
            } else if (row.resource_type === 'equipment' && !equipment.has(row.resource_id)) {
              equipment.set(row.resource_id, {
                id: row.resource_id,
                name: row.resource_name,
                category_id: row.resource_metadata?.category_id,
                status: row.resource_metadata?.status,
              });
            }

            if (row.event_id && !eventsMap.has(row.event_id)) {
              const bounds = boundsByEvent.get(row.event_id);
              eventsMap.set(row.event_id, {
                id: row.event_id,
                name: row.event_name,
                event_date: bounds?.timeline_start || row.event_start,
                event_end_date: bounds?.timeline_end || row.event_end,
                event_start_datetime: bounds?.timeline_start || row.event_start,
                event_end_datetime: bounds?.timeline_end || row.event_end,
                status: row.event_status,
                event_vehicles: [],
                event_equipment: [],
                employee_assignments: [],
              });
            }

            if (row.event_id) {
              const event = eventsMap.get(row.event_id);
              if (row.resource_type === 'vehicle') {
                event.event_vehicles.push({
                  vehicle_id: row.resource_id,
                  status: row.assignment_status,
                });
              } else if (row.resource_type === 'employee') {
                event.employee_assignments.push({
                  employee_id: row.resource_id,
                  invitation_status: row.assignment_status,
                });
              } else if (row.resource_type === 'equipment') {
                event.event_equipment.push({
                  equipment_id: row.resource_id,
                  status: row.assignment_status,
                });
              }
            }
          });

          const vehiclesArray = Array.from(vehicles.values());
          const employeesArray = Array.from(employees.values());
          const equipmentArray = Array.from(equipment.values());
          const eventsArray = Array.from(eventsMap.values());

          return {
            data: {
              vehicles: vehiclesArray,
              employees: employeesArray,
              equipment: equipmentArray,
              eventsWithAssignments: eventsArray,
            },
          };
        } catch (error: any) {
          console.error('Error fetching timeline resources:', error);
          return { error: { status: 'CUSTOM_ERROR', error: error.message } };
        }
      },
      providesTags: ['TimelineResources'],
    }),
  }),
});

export const {
  useGetCalendarEventsQuery,
  useGetCalendarFilterOptionsQuery,
  useCreateMeetingMutation,
  useUpdateMeetingMutation,
  useDeleteMeetingMutation,
  useGetTimelineResourcesQuery,
} = calendarApi;
