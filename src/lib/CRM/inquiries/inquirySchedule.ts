/*
 * Termin eventu zapytania w `inquiry_details`: `termin` (dzień), `event_single_day`, `event_end_date`, `event_start_time`,
 * `event_end_time`; starsze zapisy — `event_end_next_day` i godzina w terminie („YYYY-MM-DDTHH:MM” z formularza nowego
 * zapytania). Wspólne dla serwera (ustalenia i termin zapytania — `src/lib/native/inquiryWorkspace.ts`, termin w ofercie
 * z zapytania — `src/lib/native/offerEdit.ts`) i CRM (termin w „Informacjach podstawowych” oferty).
 *
 * Reguły jak `save_inquiry_brief` w bazie: event wielodniowy ma dzień zakończenia późniejszy od dnia rozpoczęcia i godzinę
 * zakończenia, jednodniowy kończy się po rozpoczęciu. „Kończy się następnego dnia” (aplikacja na telefon, starsza wersja
 * na Maca) zapisuje się jako event do następnego dnia — baza zeruje to oznaczenie przy evencie jednodniowym (u357).
 */

export type InquirySchedule = {
  /** Dzień rozpoczęcia `YYYY-MM-DD` albo pusty (bez terminu). */
  termin: string;
  eventSingleDay: boolean;
  /** Dzień zakończenia eventu wielodniowego `YYYY-MM-DD`. */
  eventEndDate: string;
  /** `HH:MM` albo pusty. */
  eventStartTime: string;
  eventEndTime: string;
};

export type InquiryScheduleDetails = {
  termin: string | null;
  event_single_day: boolean;
  event_end_date: string | null;
  event_start_time: string | null;
  event_end_time: string | null;
  event_end_next_day: false;
};

type Source = Record<string, unknown>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value));

const validDay = (day: string) => {
  if (!DAY.test(day)) return false;
  const date = new Date(`${day}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
};

/** Dzień (i godzina zapisana w terminie „YYYY-MM-DDTHH:MM”) w czasie polskim; chwila w UTC — tylko dzień. */
function dayAndTime(value: unknown): { day: string; time: string } | null {
  const raw = text(value).trim();
  if (!raw) return { day: '', time: '' };
  if (DAY.test(raw)) return validDay(raw) ? { day: raw, time: '' } : null;
  const local = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(raw);
  if (local) return validDay(local[1]) && CLOCK.test(local[2]) ? { day: local[1], time: local[2] } : null;
  const parsed = new Date(raw);
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw) || !Number.isFinite(parsed.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(parsed);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || '';
  return { day: `${part('year')}-${part('month')}-${part('day')}`, time: '' };
}

/** Godzina `HH:MM` (z bazy bywa „18:00:00”); `null` — nieprawidłowa. */
function clock(value: unknown): string | null {
  const raw = text(value).trim();
  if (!raw) return '';
  const match = /^(\d{2}:\d{2})(?::\d{2})?$/.exec(raw);
  return match && CLOCK.test(match[1]) ? match[1] : null;
}

/** Następny dzień kalendarza (`YYYY-MM-DD`). */
export function inquiryNextDay(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Termin z bazy do pól z pickerami: dzień bez godziny, godzina rozpoczęcia także z terminu „YYYY-MM-DDTHH:MM”, starsze
 * „kończy się następnego dnia” — jako event do następnego dnia.
 */
export function inquirySchedule(details: Source | null | undefined): InquirySchedule {
  const source = details || {};
  const start = dayAndTime(source.termin) || { day: '', time: '' };
  const endDate = dayAndTime(source.event_end_date)?.day || '';
  const single = typeof source.event_single_day === 'boolean' ? source.event_single_day : !endDate && source.event_end_next_day !== true;
  const overnight = source.event_end_next_day === true && !endDate && Boolean(start.day);
  return {
    termin: start.day,
    eventSingleDay: overnight ? false : single,
    eventEndDate: overnight ? inquiryNextDay(start.day) : single ? '' : endDate,
    eventStartTime: clock(source.event_start_time) || start.time,
    eventEndTime: clock(source.event_end_time) || '',
  };
}

/** Komunikat o niepoprawnym terminie albo `null` (te same reguły co baza). */
export function inquiryScheduleProblem(value: InquirySchedule): string | null {
  if (value.termin && !validDay(value.termin)) return 'Nieprawidłowa data eventu.';
  if (!value.eventSingleDay && value.eventEndDate && !validDay(value.eventEndDate)) return 'Nieprawidłowa data zakończenia eventu.';
  if ([value.eventStartTime, value.eventEndTime].some((time) => time && !CLOCK.test(time))) return 'Podaj godziny w formacie GG:MM.';
  if (!value.eventSingleDay) {
    if (!value.termin) return 'Podaj dzień rozpoczęcia eventu.';
    if (!value.eventEndDate) return 'Wybierz dzień zakończenia albo zaznacz event jednodniowy.';
    if (value.eventEndDate <= value.termin) return 'Dzień zakończenia musi być późniejszy od dnia rozpoczęcia.';
    if (!value.eventEndTime) return 'Podaj godzinę zakończenia eventu wielodniowego.';
  } else if (value.eventStartTime && value.eventEndTime && value.eventEndTime <= value.eventStartTime) {
    return 'Godzina zakończenia musi być późniejsza od rozpoczęcia. Jeśli event kończy się po północy, wybierz event wielodniowy.';
  }
  return null;
}

/**
 * Pola formularza (`termin`, `eventSingleDay`, `eventEndDate`, `eventStartTime`, `eventEndTime`, starsze `eventEndNextDay`)
 * → pola `inquiry_details`. Błąd danych — wyjątek z komunikatem dla pracownika.
 */
export function inquiryScheduleDetails(input: Source): InquiryScheduleDetails {
  const start = dayAndTime(input.termin);
  if (!start) throw new Error('Nieprawidłowa data eventu.');
  const end = dayAndTime(input.eventEndDate);
  if (!end) throw new Error('Nieprawidłowa data zakończenia eventu.');
  const startTime = clock(input.eventStartTime);
  const endTime = clock(input.eventEndTime);
  if (startTime === null || endTime === null) throw new Error('Podaj godziny w formacie GG:MM.');
  let single = input.eventSingleDay !== false;
  let endDate = single ? '' : end.day;
  // Starsze aplikacje: „kończy się następnego dnia” przy evencie jednodniowym — zapis jako event do następnego dnia.
  if (single && input.eventEndNextDay === true && endTime && start.day) {
    single = false;
    endDate = inquiryNextDay(start.day);
  }
  const value: InquirySchedule = {
    termin: start.day, eventSingleDay: single, eventEndDate: endDate, eventStartTime: startTime || start.time, eventEndTime: endTime,
  };
  const problem = inquiryScheduleProblem(value);
  if (problem) throw new Error(problem);
  return {
    termin: value.termin || null,
    event_single_day: value.eventSingleDay,
    event_end_date: value.eventSingleDay ? null : value.eventEndDate,
    event_start_time: value.eventStartTime || null,
    event_end_time: value.eventEndTime || null,
    event_end_next_day: false,
  };
}

/** Czy termin się zmienił (porównanie pól po normalizacji). */
export const inquiryScheduleKey = (value: InquirySchedule) => [
  value.termin, value.eventSingleDay ? '1' : '0', value.eventSingleDay ? '' : value.eventEndDate, value.eventStartTime, value.eventEndTime,
].join('|');
