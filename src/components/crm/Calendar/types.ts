export interface CalendarEvent {
  id: string;
  name: string;
  event_date: string;
  event_end_date: string | null;
  status: string;
  operational_label?: string;
  created_by?: string | null;
  color?: string;
  location?: string;
  organization?: { id?: string; name: string; alias?: string | null } | null;
  contact_person?: { id?: string; full_name?: string | null } | null;
  category?: {
    name: string;
    color?: string;
    custom_icon?: { svg_code?: string | null } | null;
  } | null;
  is_meeting?: boolean;
  is_inquiry?: boolean;
  meeting_data?: any;
  inquiry_data?: {
    task_id: string;
    inquiry_stage?: string | null;
    win_probability?: number | null;
    client_label?: string | null;
    [key: string]: any;
  };
  assigned_employees?: { id: string; name: string; surname: string }[];
  event_vehicles?: any[];
  event_equipment?: any[];
  /** Wydarzenie innego sprzedawcy (get_sales_colleague_events) — tylko do odczytu, bez kwot. */
  sales_colleague?: boolean;
  sales_colleague_seller?: string | null;
}


export type EventStatus =
  | 'inquiry'
  | 'offer_to_send'
  | 'offer_sent'
  | 'offer_accepted'
  | 'in_preparation'
  | 'ready_for_live'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'settled'
  | 'invoiced';

export interface EquipmentBooking {
  id: string;
  equipment_id: string;
  quantity: number;
  start_date: string;
  end_date: string;
  equipment?: {
    name: string;
    category: string;
  };
}

export interface EmployeeAssignment {
  id: string;
  employee_id: string;
  role?: string;
  hours?: number;
  employee?: {
    first_name: string;
    last_name: string;
    position?: string;
  };
}

export interface EventTask {
  id: string;
  title: string;
  status: 'todo' | 'in_progress' | 'done' | 'cancelled';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  assigned_to?: string;
  due_date?: string;
}

export type CalendarView = 'month' | 'week' | 'day' | 'employee' | 'timeline';

export interface CalendarViewProps {
  currentDate: Date;
  events: CalendarEvent[];
  onDateClick: (date: Date) => void;
  onEventClick: (event: CalendarEvent) => void;
  onEventHover?: (event: CalendarEvent | null, position?: { x: number; y: number }) => void;
  /** Dni ustawowo wolne (klucz RRRR-MM-DD). */
  holidays?: Map<string, { date: string; name: string }>;
}
