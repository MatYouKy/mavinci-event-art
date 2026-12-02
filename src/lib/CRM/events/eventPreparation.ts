/*
 * „Przygotowanie eventu” — kreator obok „Karty imprezy” (CRM `EventPreparationWizard`; aplikacja mobilna i Mac — te same
 * zasady). Dane: RPC `get_event_preparation`, kolizje z innymi eventami tego dnia: `get_event_schedule_context`
 * (`scheduleContext.ts`; kopia w aplikacji mobilnej: `mobile/src/lib/eventPreparation.ts`, Mac — kroki liczone na serwerze,
 * `src/lib/native/eventPreparation.ts`). Kreator niczego nie blokuje — każdy krok ma stan (gotowe / do uwagi / do zrobienia / nie dotyczy),
 * krótkie podsumowanie, fakty i zakładkę, w której się to ustala; można przejść do dowolnego kroku w dowolnej chwili.
 * Kolejność: ramy czasowe → sprzęt → stanowiska i kierownik → ludzie → logistyka → kontrola i wysyłka.
 */

import { personIssues, vehicleIssues, type ScheduleContext, type ScheduleSpan } from './scheduleContext';

export type PreparationStepKey = 'frame' | 'equipment' | 'positions' | 'people' | 'logistics' | 'control';
/** `none` — krok nie dotyczy tego eventu (np. bez sprzętu, bez transportu). */
export type PreparationStatus = 'done' | 'attention' | 'todo' | 'none';
export type PreparationTone = 'ok' | 'warn' | 'bad' | 'info';
export type PreparationTab = 'phases' | 'equipment' | 'team' | 'logistics';

export type PreparationSpan = { id: string; name: string; start: number; end: number };

export type EventPreparation = {
  frame: {
    count: number;
    setup: boolean;
    main: boolean;
    teardown: boolean;
    travel: boolean;
    overlaps: number;
    phases: Array<{ name: string; start: number; end: number }>;
  };
  equipment: {
    rows: number;
    manual: number;
    fromOffer: number;
    external: number;
    shortages: number;
    acceptedOffer: boolean;
    warehouse: { needed: boolean; handedOver: boolean; accepted: boolean; acceptedBy: string | null; caretaker: string | null; ready: boolean };
  };
  positions: {
    manager: string | null;
    required: Array<{ role: string; quantity: number; optionalQuantity: number; assigned: number }>;
    roles: Array<{ role: string; count: number }>;
    withoutRole: number;
  };
  people: {
    team: number;
    accepted: number;
    pending: number;
    rejected: number;
    withoutHours: number;
    pendingNames: string[];
    withoutHoursNames: string[];
  };
  logistics: { vehicles: number; external: number; withoutDriver: number; offPhases: number; withoutDriverNames: string[] };
  send: { recipients: number; lastSentAt: number | null; changedAt: number | null };
  /** Czasy ludzi i aut w tym evencie — do kolizji z innymi eventami tego dnia. */
  spans: { people: PreparationSpan[]; vehicles: PreparationSpan[] };
};

export type PreparationFact = { text: string; tone: PreparationTone };

export type PreparationStep = {
  key: PreparationStepKey;
  number: number;
  title: string;
  status: PreparationStatus;
  summary: string;
  facts: PreparationFact[];
  tab: PreparationTab;
  tabLabel: string;
  /** Co robi ten krok i po co. */
  help: string;
};

/** Kolizje i przejazdy ludzi i aut tego eventu z innymi eventami tego dnia (z `scheduleContext.ts`). */
export type PreparationIssues = { overlaps: number; possible: number; travel: number; lines: string[] };

export const PREPARATION_STATUS_LABELS: Record<PreparationStatus, string> = {
  done: 'Gotowe',
  attention: 'Do uwagi',
  todo: 'Do zrobienia',
  none: 'Nie dotyczy',
};

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const int = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 0;
};
const flag = (value: unknown) => value === true;
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const time = (value: unknown): number | null => {
  const parsed = typeof value === 'string' && value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const names = (value: unknown) => list(value).map(text).filter((name): name is string => Boolean(name));
const spans = (value: unknown, idKey: string): PreparationSpan[] =>
  list(value).flatMap((item) => {
    const row = record(item);
    const id = text(row[idKey]);
    const start = time(row.start);
    const end = time(row.end);
    return id && start != null && end != null && end > start ? [{ id, name: text(row.name) || '', start, end }] : [];
  });

/** Wynik RPC `get_event_preparation`; null — brak danych. */
export function parseEventPreparation(raw: unknown): EventPreparation | null {
  const data = record(raw);
  if (!Object.keys(data).length) return null;
  const frame = record(data.frame);
  const equipment = record(data.equipment);
  const warehouse = record(equipment.warehouse);
  const positions = record(data.positions);
  const people = record(data.people);
  const logistics = record(data.logistics);
  const send = record(data.send);
  const spanData = record(data.spans);
  return {
    frame: {
      count: int(frame.count),
      setup: flag(frame.setup),
      main: flag(frame.main),
      teardown: flag(frame.teardown),
      travel: flag(frame.travel),
      overlaps: int(frame.overlaps),
      phases: list(frame.phases).flatMap((item) => {
        const row = record(item);
        const start = time(row.start);
        const end = time(row.end);
        return start != null && end != null ? [{ name: text(row.name) || 'Faza', start, end }] : [];
      }),
    },
    equipment: {
      rows: int(equipment.rows),
      manual: int(equipment.manual),
      fromOffer: int(equipment.from_offer),
      external: int(equipment.external),
      shortages: int(equipment.shortages),
      acceptedOffer: flag(equipment.accepted_offer),
      warehouse: {
        needed: flag(warehouse.needed),
        handedOver: flag(warehouse.handed_over),
        accepted: flag(warehouse.accepted),
        acceptedBy: text(warehouse.accepted_by),
        caretaker: text(warehouse.caretaker),
        ready: flag(warehouse.ready),
      },
    },
    positions: {
      manager: text(positions.manager),
      required: list(positions.required).flatMap((item) => {
        const row = record(item);
        const role = text(row.role);
        return role ? [{ role, quantity: int(row.quantity), optionalQuantity: int(row.optional_quantity), assigned: int(row.assigned) }] : [];
      }),
      roles: list(positions.roles).flatMap((item) => {
        const row = record(item);
        const role = text(row.role);
        return role ? [{ role, count: int(row.count) }] : [];
      }),
      withoutRole: int(positions.without_role),
    },
    people: {
      team: int(people.team),
      accepted: int(people.accepted),
      pending: int(people.pending),
      rejected: int(people.rejected),
      withoutHours: int(people.without_hours),
      pendingNames: names(people.pending_names),
      withoutHoursNames: names(people.without_hours_names),
    },
    logistics: {
      vehicles: int(logistics.vehicles),
      external: int(logistics.external),
      withoutDriver: int(logistics.without_driver),
      offPhases: int(logistics.off_phases),
      withoutDriverNames: names(logistics.without_driver_names),
    },
    send: { recipients: int(send.recipients), lastSentAt: time(send.last_sent_at), changedAt: time(send.changed_at) },
    spans: { people: spans(spanData.people, 'employee_id'), vehicles: spans(spanData.vehicles, 'vehicle_id') },
  };
}

const pad = (value: number) => String(value).padStart(2, '0');
const stamp = (value: number) => {
  const date = new Date(value);
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const range = (start: number, end: number) => {
  const sameDay = new Date(start).toDateString() === new Date(end).toDateString();
  const endDate = new Date(end);
  return `${stamp(start)}–${sameDay ? `${pad(endDate.getHours())}:${pad(endDate.getMinutes())}` : stamp(end)}`;
};
/** Odmiana: 1 faza, 2 fazy, 5 faz, 22 fazy. */
const plural = (count: number, one: string, few: string, many: string) => {
  const tens = count % 100;
  const units = count % 10;
  const word = count === 1 ? one : units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? few : many;
  return `${count} ${word}`;
};
const people = (count: number) => plural(count, 'osoba', 'osoby', 'osób');
const items = (count: number) => plural(count, 'pozycja', 'pozycje', 'pozycji');
const cars = (count: number) => plural(count, 'auto', 'auta', 'aut');
const phases = (count: number) => plural(count, 'faza', 'fazy', 'faz');
const shortList = (values: string[], max = 4) =>
  values.length > max ? `${values.slice(0, max).join(', ')} i ${values.length - max} więcej` : values.join(', ');

const HELP: Record<PreparationStepKey, string> = {
  frame:
    'Fazy dzielą event na etapy pracy: montaż, realizację i demontaż (oraz dojazd, powrót, załadunek i rozładunek). Z faz wynikają godziny pracy zespołu, wyjazdy aut i terminy montażu i demontażu w umowie.',
  equipment:
    'Sprzęt ustalasz zaraz po ramach czasowych — od niego zależy, ilu ludzi i jakich aut potrzeba, i jak długo trwa montaż. Braki trzeba wynająć albo zamienić, a magazyn przyjmuje event do przygotowania po przekazaniu przez sprzedawcę.',
  positions:
    'Stanowiska to role, których event potrzebuje (z produktów zaakceptowanej oferty), i kierownik realizacji, który prowadzi event na miejscu. Najpierw ustalasz, kogo potrzeba, potem przypisujesz konkretne osoby.',
  people:
    'Osoby w zespole eventu dostają zaproszenie i godziny pracy w fazach. Tu widać, kto jeszcze nie odpowiedział i kto nie ma godzin.',
  logistics:
    'Auta i kierowcy z zakładki Logistyka. Auto powinno mieć kierowcę i być przypięte do faz (dojazd, powrót) — wtedy jego zajętość i praca kierowcy wynikają z harmonogramu.',
  control:
    'Na koniec sprawdzenie: nakładające się fazy, kolizje ludzi i aut z innymi eventami tego dnia i za mało czasu na przejazd. Potem harmonogram trafia do zespołu (zakładka Zespół — wysyłka timeline’u); po każdej istotnej zmianie godzin warto go wysłać ponownie.',
};

/** Kroki kreatora w kolejności przygotowania. */
export function preparationSteps(data: EventPreparation, issues: PreparationIssues | null): PreparationStep[] {
  const steps: PreparationStep[] = [];

  // 1. Ramy czasowe
  {
    const { frame } = data;
    const missing = [!frame.setup && 'Montaż', !frame.main && 'Realizacja', !frame.teardown && 'Demontaż'].filter(Boolean) as string[];
    const facts: PreparationFact[] = frame.phases.slice(0, 8).map((phase) => ({ text: `${phase.name}: ${range(phase.start, phase.end)}`, tone: 'info' }));
    if (frame.phases.length > 8) facts.push({ text: `i ${phases(frame.phases.length - 8)} więcej`, tone: 'info' });
    if (missing.length && frame.count) facts.unshift({ text: `Brakuje faz: ${missing.join(', ')}`, tone: 'warn' });
    if (frame.overlaps) facts.unshift({ text: `Nakładające się fazy: ${frame.overlaps}`, tone: 'bad' });
    const status: PreparationStatus = !frame.count ? 'todo' : missing.length || frame.overlaps ? 'attention' : 'done';
    steps.push({
      key: 'frame', number: 1, title: 'Ramy czasowe', status,
      summary: !frame.count
        ? 'Brak faz — dodaj montaż, realizację i demontaż.'
        : missing.length
          ? `${phases(frame.count)} · brakuje: ${missing.join(', ')}`
          : frame.overlaps
            ? `${phases(frame.count)} · fazy nakładają się`
            : `${phases(frame.count)} — montaż, realizacja i demontaż są`,
      facts, tab: 'phases', tabLabel: 'Harmonogram', help: HELP.frame,
    });
  }

  // 2. Sprzęt
  {
    const { equipment } = data;
    const { warehouse } = equipment;
    const facts: PreparationFact[] = [];
    if (equipment.rows) {
      facts.push({ text: `Z oferty: ${equipment.fromOffer} · dodane ręcznie: ${equipment.manual}`, tone: 'info' });
    }
    if (equipment.shortages) facts.push({ text: `Braki do rozwiązania (wynajem albo zamiana): ${items(equipment.shortages)}`, tone: 'bad' });
    if (equipment.external) facts.push({ text: `Wynajem zewnętrzny: ${items(equipment.external)}`, tone: 'info' });
    if (warehouse.needed) {
      if (warehouse.ready) facts.push({ text: 'Magazyn: sprzęt gotowy do wydania', tone: 'ok' });
      else if (warehouse.accepted)
        facts.push({ text: `Magazyn: przyjęty do przygotowania${warehouse.caretaker || warehouse.acceptedBy ? ` (${warehouse.caretaker || warehouse.acceptedBy})` : ''}`, tone: 'ok' });
      else if (warehouse.handedOver) facts.push({ text: 'Magazyn: przekazany — czeka na przyjęcie', tone: 'warn' });
      else facts.push({ text: 'Magazyn: sprzedawca jeszcze nie przekazał eventu', tone: 'warn' });
    }
    const status: PreparationStatus = !equipment.rows
      ? warehouse.needed ? 'todo' : 'none'
      : equipment.shortages || (warehouse.needed && !warehouse.accepted) ? 'attention' : 'done';
    steps.push({
      key: 'equipment', number: 2, title: 'Sprzęt', status,
      summary: !equipment.rows
        ? warehouse.needed ? 'Brak sprzętu na liście eventu.' : 'Event bez sprzętu.'
        : `${items(equipment.rows)}${equipment.shortages ? ` · braki: ${equipment.shortages}` : ''}${warehouse.needed ? ` · magazyn: ${warehouse.ready ? 'gotowe' : warehouse.accepted ? 'przyjęty' : 'nieprzyjęty'}` : ''}`,
      facts, tab: 'equipment', tabLabel: 'Sprzęt', help: HELP.equipment,
    });
  }

  // 3. Stanowiska i kierownik
  {
    const { positions } = data;
    const needed = positions.required.reduce((sum, item) => sum + item.quantity, 0);
    const facts: PreparationFact[] = [
      positions.manager
        ? { text: `Kierownik realizacji: ${positions.manager}`, tone: 'ok' }
        : { text: 'Brak kierownika realizacji — wyznacz go w zakładce Zespół', tone: 'warn' },
    ];
    for (const item of positions.required) {
      const label = item.quantity
        ? `${item.role}: ${item.assigned}/${item.quantity}${item.optionalQuantity ? ` (+${item.optionalQuantity} opcjonalnie)` : ''}`
        : `${item.role}: opcjonalnie ${item.optionalQuantity}${item.assigned ? ` · w zespole ${item.assigned}` : ''}`;
      facts.push({ text: label, tone: !item.quantity ? 'info' : item.assigned >= item.quantity ? 'ok' : 'warn' });
    }
    if (!positions.required.length) facts.push({ text: 'Oferta nie określa stanowisk — role ustalasz w zakładce Zespół', tone: 'info' });
    if (positions.withoutRole) facts.push({ text: `Bez roli w zespole: ${people(positions.withoutRole)}`, tone: 'warn' });
    const short = positions.required.filter((item) => item.quantity > item.assigned);
    const status: PreparationStatus = !positions.manager || short.length || positions.withoutRole ? 'attention' : 'done';
    steps.push({
      key: 'positions', number: 3, title: 'Stanowiska i kierownik', status,
      summary: [
        positions.manager ? `kierownik: ${positions.manager}` : 'brak kierownika',
        needed ? `stanowiska z oferty: ${needed}${short.length ? ` · nieobsadzone: ${short.reduce((sum, item) => sum + item.quantity - item.assigned, 0)}` : ''}` : null,
      ].filter(Boolean).join(' · ').replace(/^./, (char) => char.toUpperCase()),
      facts, tab: 'team', tabLabel: 'Zespół', help: HELP.positions,
    });
  }

  // 4. Ludzie
  {
    const { people: team } = data;
    const facts: PreparationFact[] = [];
    if (team.pending) facts.push({ text: `Czeka na odpowiedź: ${shortList(team.pendingNames)}`, tone: 'warn' });
    if (team.withoutHours) facts.push({ text: `Bez godzin w fazach: ${shortList(team.withoutHoursNames)}`, tone: 'warn' });
    if (team.rejected) facts.push({ text: `Odmówiło: ${people(team.rejected)}`, tone: 'info' });
    if (team.team && !team.pending && !team.withoutHours) facts.push({ text: 'Wszyscy potwierdzili i mają godziny', tone: 'ok' });
    const status: PreparationStatus = !team.team ? 'todo' : team.pending || team.withoutHours ? 'attention' : 'done';
    steps.push({
      key: 'people', number: 4, title: 'Ludzie', status,
      summary: !team.team
        ? 'Nikt nie jest w zespole eventu.'
        : `${people(team.team)} · potwierdziło ${team.accepted}${team.withoutHours ? ` · bez godzin: ${team.withoutHours}` : ''}`,
      facts, tab: 'team', tabLabel: 'Zespół', help: HELP.people,
    });
  }

  // 5. Logistyka
  {
    const { logistics, equipment, frame } = data;
    const facts: PreparationFact[] = [];
    if (logistics.withoutDriver) facts.push({ text: `Bez kierowcy: ${shortList(logistics.withoutDriverNames)}`, tone: 'warn' });
    if (logistics.offPhases) facts.push({ text: `Auta nieprzypięte do faz: ${logistics.offPhases}`, tone: 'warn' });
    if (logistics.vehicles && !frame.travel) facts.push({ text: 'Brak faz dojazdu i powrotu — czasy przejazdu z Logistyki możesz przenieść na Harmonogram', tone: 'warn' });
    if (logistics.external) facts.push({ text: `Auta zewnętrzne: ${logistics.external}`, tone: 'info' });
    if (logistics.vehicles && !logistics.withoutDriver && !logistics.offPhases) facts.push({ text: 'Każde auto ma kierowcę i jest w fazach', tone: 'ok' });
    const status: PreparationStatus = !logistics.vehicles
      ? equipment.rows ? 'todo' : 'none'
      : logistics.withoutDriver || logistics.offPhases || !frame.travel ? 'attention' : 'done';
    steps.push({
      key: 'logistics', number: 5, title: 'Logistyka', status,
      summary: !logistics.vehicles
        ? equipment.rows ? 'Brak aut — sprzęt trzeba przewieźć.' : 'Event bez transportu.'
        : `${cars(logistics.vehicles)}${logistics.withoutDriver ? ` · bez kierowcy: ${logistics.withoutDriver}` : ''}${logistics.offPhases ? ` · poza fazami: ${logistics.offPhases}` : ''}`,
      facts, tab: 'logistics', tabLabel: 'Logistyka', help: HELP.logistics,
    });
  }

  // 6. Kontrola i wysyłka
  {
    const { frame, send } = data;
    const facts: PreparationFact[] = [];
    if (frame.overlaps) facts.push({ text: `Nakładające się fazy: ${frame.overlaps}`, tone: 'bad' });
    for (const line of (issues?.lines ?? []).slice(0, 6)) facts.push({ text: line, tone: line.includes(': Kolizja ') ? 'bad' : 'warn' });
    if (issues && issues.lines.length > 6) facts.push({ text: `i jeszcze ${plural(issues.lines.length - 6, 'uwaga', 'uwagi', 'uwag')} — zobacz Harmonogram`, tone: 'bad' });
    const changedAfter = send.lastSentAt != null && send.changedAt != null && send.changedAt > send.lastSentAt + 60_000;
    if (!send.recipients) facts.push({ text: 'Nikt nie ma godzin w fazach — harmonogramu nie ma komu wysłać', tone: 'warn' });
    else if (send.lastSentAt == null) facts.push({ text: `Harmonogram nie był wysłany zespołowi (${people(send.recipients)})`, tone: 'warn' });
    else if (changedAfter) facts.push({ text: `Zmiany w fazach po ostatniej wysyłce (${stamp(send.lastSentAt)}) — wyślij ponownie`, tone: 'warn' });
    else facts.push({ text: `Harmonogram wysłany ${stamp(send.lastSentAt)}`, tone: 'ok' });
    const problems = frame.overlaps + (issues ? issues.overlaps + issues.possible + issues.travel : 0);
    const status: PreparationStatus = problems
      ? 'attention'
      : !send.recipients ? 'todo' : send.lastSentAt == null || changedAfter ? 'attention' : 'done';
    steps.push({
      key: 'control', number: 6, title: 'Kontrola i wysyłka', status,
      summary: [
        problems ? `uwagi: ${problems}` : 'bez kolizji',
        !send.recipients ? 'brak odbiorców' : send.lastSentAt == null ? 'niewysłany' : changedAfter ? 'zmiany po wysyłce' : 'wysłany',
      ].join(' · ').replace(/^./, (char) => char.toUpperCase()),
      facts, tab: 'phases', tabLabel: 'Harmonogram', help: HELP.control,
    });
  }

  return steps;
}

/** Kolizje i przejazdy ludzi i aut tego eventu wobec innych eventów tego dnia (pusty kontekst — bez uwag). */
export function preparationIssues(data: EventPreparation, context: ScheduleContext | null): PreparationIssues {
  const result: PreparationIssues = { overlaps: 0, possible: 0, travel: 0, lines: [] };
  if (!context || (!context.people.length && !context.vehicles.length)) return result;
  const group = (spans: PreparationSpan[]) => {
    const map = new Map<string, { name: string; spans: ScheduleSpan[] }>();
    for (const span of spans) {
      const entry = map.get(span.id) ?? { name: span.name, spans: [] };
      entry.spans.push({ start: span.start, end: span.end });
      map.set(span.id, entry);
    }
    return map;
  };
  group(data.spans.people).forEach((entry, id) => {
    for (const issue of personIssues(id, entry.spans, context)) {
      if (issue.severity === 'travel') result.travel += 1;
      else if (issue.severity === 'possible') result.possible += 1;
      else result.overlaps += 1;
      result.lines.push(`${entry.name || 'Pracownik'}: ${issue.message}`);
    }
  });
  group(data.spans.vehicles).forEach((entry, id) => {
    for (const issue of vehicleIssues(id, entry.spans, context)) {
      result.overlaps += 1;
      result.lines.push(`${entry.name || 'Auto'}: ${issue.message}`);
    }
  });
  return result;
}

/** Pierwszy krok, który wymaga pracy (do zrobienia albo do uwagi); wszystko gotowe — ostatni. */
export function firstOpenStep(steps: PreparationStep[]): number {
  const index = steps.findIndex((step) => step.status === 'todo' || step.status === 'attention');
  return index >= 0 ? index : Math.max(0, steps.length - 1);
}

/** „4 z 6 gotowe” — kroki „nie dotyczy” nie liczą się do całości. */
export function preparationProgress(steps: PreparationStep[]): { done: number; total: number } {
  const relevant = steps.filter((step) => step.status !== 'none');
  return { done: relevant.filter((step) => step.status === 'done').length, total: relevant.length };
}
