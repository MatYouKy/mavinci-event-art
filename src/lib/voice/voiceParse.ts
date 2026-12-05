/*
 * Szybki wpis głosem (u354, `docs/voice-capture.md`) — rozstrzyganie bez AI: termin (dzień tygodnia sprzeczny z datą → wybór),
 * godziny (brak końca → 1 h, brak godziny → cały dzień), dopasowanie lokalizacji i kontaktu z CRM, tekst potwierdzenia do
 * odczytania przez Siri / zegarek. AI (serwer) zwraca tylko rodzaj wpisu i to, co usłyszało (`VoiceParsed`); tu decydujemy,
 * co zapisać. Strefa: Europe/Warsaw.
 */

export const WEEKDAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'] as const;
const MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];

export type VoiceKind = 'meeting' | 'task' | 'inquiry';
export const VOICE_KIND_LABELS: Record<VoiceKind, string> = { meeting: 'spotkanie', task: 'zadanie', inquiry: 'zapytanie' };

/** To, co AI rozpoznało w wypowiedzi (puste pola = nie powiedziano). */
export type VoiceParsed = {
  kind: VoiceKind;
  title: string;
  date: string;
  weekdaySaid: string;
  start: string;
  end: string;
  durationMinutes: number;
  place: string;
  person: string;
  company: string;
  phone: string;
  lastCall: boolean;
  guests: number;
  budget: string;
  scope: string;
  source: string;
  priority: string;
  notes: string;
  /** Pracownicy do dodania do zadania („dodaj do zadania Mariusza Jeglińskiego”) — imię i nazwisko w mianowniku (u359). */
  assignees: string[];
};

export type VoiceOption = { label: string; date: string };
export type DateResolution =
  | { kind: 'ok'; date: string }
  | { kind: 'choice'; question: string; options: VoiceOption[] }
  | { kind: 'error'; speech: string };

const pad = (value: number) => String(value).padStart(2, '0');
const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;

export const plain = (value: string) => value.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');

export function warsawToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(now);
}

export function warsawClock(now: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}

export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Kalendarz dla AI: kolejne dni z nazwą dnia tygodnia (żeby „w środę”, „jutro”, „w przyszły piątek” nie wymagały liczenia). */
export function calendarAhead(today: string, days: number) {
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(today, index);
    return { date, weekday: WEEKDAYS[weekdayOf(date)] };
  });
}

/** „środa”, „w środę”, „sroda” → 3; nieznane → null. */
export function weekdayIndex(value: string): number | null {
  const text = plain(value).replace(/^(w|we)\s+/, '').trim();
  const stems = ['niedziel', 'poniedzial', 'wtor', 'sro', 'czwart', 'piat', 'sobot'];
  const index = stems.findIndex((stem) => text.startsWith(stem));
  return index >= 0 ? index : null;
}

/** „wtorek 15 grudnia” */
export function dayLabel(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${WEEKDAYS[weekdayOf(date)]} ${day} ${MONTHS[month - 1]}`;
}

/** Data i godzina w Warszawie → ISO UTC (przesunięcie z danego dnia, także czas letni). */
export function warsawIso(date: string, time: string): string {
  const [hours, minutes, seconds = 0] = time.split(':').map(Number);
  const noon = new Date(`${date}T12:00:00Z`);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', hourCycle: 'h23' }).format(noon));
  const offsetMs = (hour - 12) * 3_600_000;
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds) - offsetMs).toISOString();
}

export function normalizeTime(value: string): string | null {
  const match = /^(\d{1,2})(?::|\.)?(\d{2})?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  return hours <= 23 && minutes <= 59 ? `${pad(hours)}:${pad(minutes)}` : null;
}

/** Termin: data z wypowiedzi, dzień tygodnia tylko gdy nie podano daty; sprzeczność daty i dnia tygodnia → pytanie. */
export function resolveDate(parsed: Pick<VoiceParsed, 'date' | 'weekdaySaid'>, today: string): DateResolution {
  const said = parsed.weekdaySaid ? weekdayIndex(parsed.weekdaySaid) : null;
  if (!parsed.date || !isIsoDate(parsed.date)) {
    if (said === null) return { kind: 'error', speech: 'Nie usłyszałem daty. Powiedz na przykład: spotkanie jutro od 12 do 13 w hotelu Omega.' };
    let date = addDays(today, 1);
    while (weekdayOf(date) !== said) date = addDays(date, 1);
    return { kind: 'ok', date };
  }
  if (said === null || weekdayOf(parsed.date) === said) return { kind: 'ok', date: parsed.date };
  let nearest = parsed.date;
  for (const offset of [1, -1, 2, -2, 3, -3]) {
    const candidate = addDays(parsed.date, offset);
    if (weekdayOf(candidate) === said) { nearest = candidate; break; }
  }
  const [, month, day] = parsed.date.split('-').map(Number);
  return {
    kind: 'choice',
    question: `${day} ${MONTHS[month - 1]} to ${WEEKDAYS[weekdayOf(parsed.date)]}, nie ${WEEKDAYS[said]}. Który termin?`,
    options: [{ label: dayLabel(parsed.date), date: parsed.date }, { label: dayLabel(nearest), date: nearest }],
  };
}

export type VoiceTimes = { allDay: boolean; start: string; end: string; endDate: string };

/** Godziny: brak początku → cały dzień; brak końca → czas trwania albo 1 h; koniec przed początkiem → po północy albo +1 h. */
export function resolveTimes(parsed: Pick<VoiceParsed, 'start' | 'end' | 'durationMinutes'>, date: string): VoiceTimes {
  const start = normalizeTime(parsed.start);
  if (!start) return { allDay: true, start: '00:00:00', end: '23:59:59', endDate: date };
  const [hours, minutes] = start.split(':').map(Number);
  const startMinutes = hours * 60 + minutes;
  let end = normalizeTime(parsed.end);
  let endMinutes = end ? Number(end.slice(0, 2)) * 60 + Number(end.slice(3)) : null;
  let endDate = date;
  if (endMinutes === null) {
    const duration = parsed.durationMinutes > 0 && parsed.durationMinutes <= 24 * 60 ? Math.round(parsed.durationMinutes) : 60;
    endMinutes = startMinutes + duration;
  } else if (endMinutes <= startMinutes) {
    endMinutes = endMinutes < 6 * 60 ? endMinutes + 24 * 60 : startMinutes + 60;
  }
  if (endMinutes >= 24 * 60) { endDate = addDays(date, 1); endMinutes -= 24 * 60; }
  end = `${pad(Math.floor(endMinutes / 60))}:${pad(endMinutes % 60)}`;
  return { allDay: false, start, end, endDate };
}

const STOP_WORDS = new Set(['w', 'we', 'na', 'u', 'do', 'hotel', 'hotelu', 'restauracja', 'restauracji', 'sala', 'sali', 'centrum', 'biuro', 'biurze', 'firma', 'firmie', 'i', 'the', 'resort', 'spa']);
/** To samo słowo mimo odmiany: „omegi”–„omega”, „kowalskim”–„kowalski”, „janem”–„jan”. */
function similar(a: string, b: string) {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter >= 3 && (a.startsWith(b) || b.startsWith(a))) return true;
  let common = 0;
  while (common < shorter && a[common] === b[common]) common++;
  return common >= 4 && common >= shorter - 1;
}
const tokens = (value: string) => plain(value).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((word) => word.length > 1 && !STOP_WORDS.has(word));

/**
 * Najlepsze jednoznaczne dopasowanie nazwy: wszystkie znaczące słowa wypowiedzi muszą wystąpić w nazwie; przy kilku
 * kandydatach wygrywa ten, którego nazwa ma najmniej słów spoza wypowiedzi („Hotel Omega” przed „Omega Park Hotel”).
 * Remis — brak dopasowania (nie zgadujemy).
 */
function bestMatch<T extends { id: string; name: string }>(spoken: string, items: T[]): T | null {
  const wanted = tokens(spoken);
  if (!wanted.length) return null;
  const scored = items.map((item) => {
    const name = tokens(item.name);
    const covered = wanted.every((word) => name.some((part) => similar(word, part)));
    const extra = name.filter((part) => !wanted.some((word) => similar(word, part))).length;
    return { item, covered, extra };
  }).filter((entry) => entry.covered).sort((a, b) => a.extra - b.extra);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[1].extra === scored[0].extra) return null;
  return scored[0].item;
}

/** Lokalizacja z CRM (słowa jak „hotel”, „restauracja” pomijane). */
export const matchLocation = <T extends { id: string; name: string }>(place: string, locations: T[]): T | null => bestMatch(place, locations);

/** Kontakt z CRM po imieniu i nazwisku (odmiana — wspólny początek słowa). */
export const matchContact = <T extends { id: string; name: string }>(person: string, contacts: T[]): T | null => bestMatch(person, contacts);

/**
 * Pracownicy z wypowiedzi (u359): każde imię i nazwisko jednoznacznie w zespole (imię i nazwisko albo pseudonim);
 * mówiący jest przypisany zawsze, więc nie wraca na liście. `unknown` — nie znaleziono albo kilka osób pasuje (nie zgadujemy).
 */
export function matchEmployees(
  spoken: string[],
  team: Array<{ id: string; name: string; nickname?: string }>,
  selfId: string,
): { ids: string[]; names: string[]; unknown: string[] } {
  const result = { ids: [] as string[], names: [] as string[], unknown: [] as string[] };
  const byName = team.map((person) => ({ id: person.id, name: person.name }));
  const byNickname = team.filter((person) => person.nickname).map((person) => ({ id: person.id, name: person.nickname || '' }));
  // Najpierw całe słowa („Mariusz” nie trafia w „Mariuszewska”), potem odmiana („Mariusza Jeglińskiego”).
  const exact = (said: string, list: Array<{ id: string; name: string }>) => {
    const wanted = tokens(said);
    const hits = wanted.length ? list.filter((item) => wanted.every((word) => tokens(item.name).includes(word))) : [];
    return hits.length === 1 ? hits[0] : null;
  };
  for (const raw of spoken) {
    const said = raw.trim();
    if (!said) continue;
    const found = exact(said, byName) || exact(said, byNickname) || bestMatch(said, byName) || bestMatch(said, byNickname);
    const person = found ? team.find((item) => item.id === found.id) : null;
    if (!person) { result.unknown.push(said); continue; }
    if (person.id === selfId || result.ids.includes(person.id)) continue;
    result.ids.push(person.id);
    result.names.push(person.name);
  }
  return result;
}

/** Numer telefonu → ostatnie 9 cyfr (porównanie z kontaktami niezależnie od +48, spacji i myślników); null, gdy to nie numer. */
export function phoneKey(value: string | null | undefined): string | null {
  const text = (value || '').trim();
  if (!/^\+?[\d\s()./-]{7,24}$/.test(text)) return null;
  const digits = text.replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-9) : null;
}

/** Potwierdzenie spotkania: „Zapisano spotkanie: wtorek 15 grudnia, 12:00–13:00, Hotel Omega, z: Jan Kowalski.” */
export function meetingSpeech(input: { date: string; times: VoiceTimes; place: string; person: string; missing: string[] }): string {
  const parts = [dayLabel(input.date), input.times.allDay ? 'cały dzień' : `${input.times.start}–${input.times.end}`];
  if (input.place) parts.push(input.place);
  if (input.person) parts.push(`z: ${input.person}`);
  const tail = input.missing.length ? ` Do uzupełnienia: ${input.missing.join(', ')}.` : '';
  return `Zapisano spotkanie: ${parts.join(', ')}.${tail}`;
}

/** „Zapisano zadanie: Wysłać ofertę do Hotelu Omega, termin: piątek 18 grudnia, 12:00.” */
export function taskSpeech(input: { title: string; date: string | null; time: string | null; person: string; assignees?: string[]; unknown?: string[] }): string {
  const due = input.date ? `termin: ${dayLabel(input.date)}${input.time ? `, ${input.time}` : ''}` : 'bez terminu';
  const people = input.assignees?.length ? `, przypisano: ${input.assignees.join(', ')}` : '';
  const unknown = input.unknown?.length ? ` Nie znalazłem w zespole: ${input.unknown.join(', ')} — dodaj w aplikacji.` : '';
  return `Zapisano zadanie: ${input.title}, ${due}${input.person ? `, dotyczy: ${input.person}` : ''}${people}.${unknown}`;
}

/** „Zapisano zapytanie: Konferencja 120 osób, klient: Jan Kowalski, termin: czwartek 14 maja.” */
export function inquirySpeech(input: { subject: string; client: string; date: string | null }): string {
  const parts = [input.subject, `klient: ${input.client}`];
  if (input.date) parts.push(`termin: ${dayLabel(input.date)}`);
  return `Zapisano zapytanie: ${parts.join(', ')}.`;
}

/** Kwota z wypowiedzi („15 tysięcy”, „15000 zł”, „15 000”) → liczba albo null. */
export function amountOf(value: string): number | null {
  const text = plain(value).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const match = /(\d+(?:[.,]\d+)?)\s*(tys|k\b)?/.exec(text.replace(/(\d)\s(?=\d{3}\b)/g, '$1'));
  if (!match) return null;
  const amount = Number(match[1].replace(',', '.')) * (match[2] ? 1000 : 1);
  return Number.isFinite(amount) && amount >= 0 && amount < 100_000_000 ? Math.round(amount) : null;
}
