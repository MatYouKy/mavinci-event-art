/*
 * Weekly i cele firmy (u563) — wspólne dla serwera i CRM: tydzień (poniedziałek–niedziela) i typy odpowiedzi API.
 */

export type WeeklyStep = {
  taskId: string;
  title: string;
  status: string;
  column: string;
  dueDate: string | null;
  done: boolean;
  eventId: string | null;
  assignees: string[];
};

export type WeeklyGoal = {
  id: string;
  title: string;
  description: string;
  serves: string;
  ownerId: string | null;
  ownerName: string | null;
  targetDate: string | null;
  status: 'active' | 'paused' | 'done';
  color: string;
  position: number;
  /** Pokazywany na ekranie TV (u566; starsza baza — brak = tak). */
  showOnScreen?: boolean;
  canEdit: boolean;
  steps: WeeklyStep[];
};

export type WeeklyDirection = { vision: string; mission: string; values: string; updatedAt: string | null };

/** Zadanie firmowe „Do zrobienia” na ekranie TV (u566) — w kolejności tablicy zadań. */
export type WeeklyScreenTask = {
  id: string; title: string; priority: string; dueDate: string | null; assignees: string[];
  /** Lista do odhaczenia zadania (punkty i podpunkty — `depth` 1). */
  checklist?: Array<{ content: string; done: boolean; depth: number }>;
};

export type WeeklyItem = { id: string; title: string; when: string | null; extra?: string | null; href: string };

export type WeeklyOverview = {
  events: WeeklyItem[];
  meetings: WeeklyItem[];
  tasksDue: WeeklyItem[];
  overdue: WeeklyItem[];
  inquiries: WeeklyItem[];
  completedLastWeek: number;
};

export type WeeklyPayload = {
  week: { start: string; end: string; label: string };
  direction: WeeklyDirection;
  goals: WeeklyGoal[];
  notes: { notes: string; decisions: string; updatedAt: string | null; updatedBy: string | null };
  overview: WeeklyOverview;
  canManageGoals: boolean;
  canEditDirection: boolean;
  employees: Array<{ id: string; name: string }>;
  /** Uczestnicy weekly (u567): widzą weekly, bez zmian. */
  members?: Array<{ id: string; name: string }>;
  /** Tylko ekran TV: potwierdzone eventy na 14 dni od dziś (bez spotkań, zapytań i zadań po terminie — to zakres sprzedaży). */
  screen?: { events: WeeklyItem[]; from: string; to: string; tasks?: WeeklyScreenTask[] };
};

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (date: Date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

/** Poniedziałek tygodnia, w którym jest `day` (YYYY-MM-DD, kalendarz bez strefy). */
export function weekStart(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : new Date();
  if (!match) date.setUTCHours(0, 0, 0, 0);
  const isoDow = (date.getUTCDay() + 6) % 7; // 0 = poniedziałek
  return isoDay(new Date(date.getTime() - isoDow * DAY));
}

export const addDays = (day: string, days: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY));

/** Dzisiejszy dzień w Polsce (YYYY-MM-DD). */
export function todayWarsaw(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Numer tygodnia ISO. */
export function isoWeek(day: string): number {
  const date = new Date(`${day}T00:00:00Z`);
  const thursday = new Date(date.getTime() + (3 - ((date.getUTCDay() + 6) % 7)) * DAY);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  return Math.ceil(((thursday.getTime() - yearStart.getTime()) / DAY + 1) / 7);
}

export function weekLabel(start: string): string {
  const end = addDays(start, 6);
  const fmt = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `Tydzień ${isoWeek(start)} · ${fmt(start)} – ${fmt(end)} ${end.slice(0, 4)}`;
}

/** Postęp celu: zrobione kroki / wszystkie (0–100). */
export const goalProgress = (goal: Pick<WeeklyGoal, 'steps' | 'status'>) => {
  if (goal.status === 'done') return 100;
  if (!goal.steps.length) return 0;
  return Math.round((goal.steps.filter((step) => step.done).length / goal.steps.length) * 100);
};
